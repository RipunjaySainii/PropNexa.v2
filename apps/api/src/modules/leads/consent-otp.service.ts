import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import {
  ACTIVE_LEAD_STATUSES,
  BUYER_CONSENT_OTP_PURPOSE,
  CONSENT_VERSION,
  type ConsentLanguage,
  type ConsentOtpRequestInput,
  type ConsentOtpResponse,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import {
  generateOtpCode,
  hashBuyerPhone,
  hashOtpCode,
  timingSafeEqualHex,
} from '../../common/crypto/token-hash';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import type { DbExecutor } from '../../db/db.module';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  commissionMandates,
  leads,
  otpChallenges,
  partnerProfiles,
  projects,
} from '../../db/schema';
import { AppConfigService } from '../../config/app-config.service';
import { OTP_SENDER, type OtpSender } from '../../adapters/otp/otp-sender';
import { AuditService } from '../audit/audit.service';
import {
  consentContextType,
  consentPurposeText,
  parseConsentLanguage,
} from './consent-purpose';

export const CONSENT_OTP_TTL_MINUTES = 10;
export const CONSENT_OTP_MAX_ATTEMPTS = 5;
export const CONSENT_OTP_RATE_WINDOW_MINUTES = 10;
export const CONSENT_OTP_RATE_LIMIT = 5;

export type ConsumeConsentOtpOutcome =
  | {
      ok: true;
      challengeId: string;
      language: ConsentLanguage;
      purposeTextSnapshot: string;
      verifiedAt: Date;
    }
  | {
      ok: false;
      reason: 'missing' | 'invalid' | 'expired' | 'max_attempts';
    };

@Injectable()
export class ConsentOtpService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly config: AppConfigService,
    @Inject(OTP_SENDER) private readonly otpSender: OtpSender,
    private readonly audit: AuditService,
  ) {}

  async sendConsentOtp(
    user: AuthenticatedUser,
    input: ConsentOtpRequestInput,
    meta: RequestAuditMeta,
  ): Promise<ConsentOtpResponse> {
    const [profile] = await this.db
      .select({ kycStatus: partnerProfiles.kycStatus })
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, user.userId))
      .limit(1);
    if (!profile || profile.kycStatus !== 'APPROVED') {
      throw new AppError(
        'PARTNER_KYC_REQUIRED',
        'Partner KYC must be APPROVED before sending buyer consent OTPs.',
      );
    }

    const [project] = await this.db
      .select({ id: projects.id, title: projects.title })
      .from(projects)
      .where(and(eq(projects.id, input.projectId), eq(projects.approvalStatus, 'LIVE')))
      .limit(1);
    if (!project) {
      throw new AppError('NOT_FOUND', 'Live project not found.');
    }

    const now = new Date();
    const [activeMandate] = await this.db
      .select({ id: commissionMandates.id })
      .from(commissionMandates)
      .where(
        and(
          eq(commissionMandates.projectId, project.id),
          eq(commissionMandates.isActive, true),
          isNull(commissionMandates.effectiveTo),
          lte(commissionMandates.effectiveFrom, now),
        ),
      )
      .limit(1);
    if (!activeMandate) {
      throw new AppError(
        'MANDATE_NOT_ACTIVE',
        'No active commission mandate exists for this project.',
      );
    }

    const pepper = this.config.env.PHONE_HASH_PEPPER;
    const phoneE164 = input.buyerPhone;
    const buyerPhoneHash = hashBuyerPhone(phoneE164, pepper);

    const [existing] = await this.db
      .select({ id: leads.id })
      .from(leads)
      .where(
        and(
          eq(leads.projectId, project.id),
          eq(leads.buyerPhoneHash, buyerPhoneHash),
          inArray(leads.status, [...ACTIVE_LEAD_STATUSES]),
        ),
      )
      .limit(1);
    if (existing) {
      throw new AppError(
        'DUPLICATE_ACTIVE_LEAD',
        'An active lead already exists for this buyer and project.',
        { duplicateFound: true },
      );
    }

    const cutoff = new Date(Date.now() - CONSENT_OTP_RATE_WINDOW_MINUTES * 60 * 1000);
    const [countRow] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(otpChallenges)
      .where(
        and(
          eq(otpChallenges.phoneE164, phoneE164),
          eq(otpChallenges.purpose, BUYER_CONSENT_OTP_PURPOSE),
          gte(otpChallenges.createdAt, cutoff),
        ),
      );
    if (Number(countRow?.value ?? 0) >= CONSENT_OTP_RATE_LIMIT) {
      throw new AppError('RATE_LIMITED', 'Too many consent OTP requests. Try again later.', {
        maxPerWindow: CONSENT_OTP_RATE_LIMIT,
        windowMinutes: CONSENT_OTP_RATE_WINDOW_MINUTES,
      });
    }

    const language = input.consentLanguage;
    const purposeTextSnapshot = consentPurposeText(language);
    const code = generateOtpCode();
    const codeHash = hashOtpCode({
      pepper,
      purpose: BUYER_CONSENT_OTP_PURPOSE,
      phoneE164,
      code,
    });
    const expiresAt = new Date(Date.now() + CONSENT_OTP_TTL_MINUTES * 60 * 1000);

    const challenge = await this.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(otpChallenges)
        .values({
          purpose: BUYER_CONSENT_OTP_PURPOSE,
          phoneE164,
          codeHash,
          contextRefType: consentContextType(language),
          contextRefId: project.id,
          maxAttempts: CONSENT_OTP_MAX_ATTEMPTS,
          expiresAt,
        })
        .returning({ id: otpChallenges.id, expiresAt: otpChallenges.expiresAt });

      await this.audit.log(
        {
          actorUserId: user.userId,
          actorRole: user.role,
          action: 'CONSENT_OTP_SENT',
          entityType: 'otp_challenge',
          entityId: inserted.id,
          afterJson: {
            purpose: BUYER_CONSENT_OTP_PURPOSE,
            projectId: project.id,
            consentLanguage: language,
            consentVersion: CONSENT_VERSION,
            expiresAt: expiresAt.toISOString(),
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return inserted;
    });

    await this.otpSender.sendOtp({
      phoneE164,
      purpose: BUYER_CONSENT_OTP_PURPOSE,
      code,
      expiresAt: challenge.expiresAt,
    });

    return {
      challengeId: challenge.id,
      purposeTextSnapshot,
      consentVersion: CONSENT_VERSION,
      expiresAt: challenge.expiresAt.toISOString(),
    };
  }

  /**
   * Atomically verifies and consumes a BUYER_CONSENT challenge inside the
   * caller's PostgreSQL transaction. Invalid attempts are persisted by returning
   * an outcome rather than throwing inside the transaction.
   */
  async consumeInTransaction(
    tx: DbExecutor,
    params: {
      challengeId: string;
      phoneE164: string;
      projectId: string;
      code: string;
      actorUserId: string;
      actorRole: string;
      meta: RequestAuditMeta;
    },
  ): Promise<ConsumeConsentOtpOutcome> {
    const [challenge] = await tx
      .select()
      .from(otpChallenges)
      .where(eq(otpChallenges.id, params.challengeId))
      .limit(1)
      .for('update');

    if (!challenge) return { ok: false, reason: 'missing' };

    const language = parseConsentLanguage(challenge.contextRefType);
    if (
      challenge.purpose !== BUYER_CONSENT_OTP_PURPOSE ||
      challenge.phoneE164 !== params.phoneE164 ||
      challenge.contextRefId !== params.projectId ||
      !language
    ) {
      return { ok: false, reason: 'invalid' };
    }

    const now = new Date();
    if (challenge.verifiedAt) return { ok: false, reason: 'invalid' };
    if (challenge.expiresAt.getTime() <= now.getTime()) {
      return { ok: false, reason: 'expired' };
    }
    if (challenge.attemptsCount >= challenge.maxAttempts) {
      return { ok: false, reason: 'max_attempts' };
    }

    const expectedHash = hashOtpCode({
      pepper: this.config.env.PHONE_HASH_PEPPER,
      purpose: BUYER_CONSENT_OTP_PURPOSE,
      phoneE164: params.phoneE164,
      code: params.code,
    });

    if (!timingSafeEqualHex(expectedHash, challenge.codeHash)) {
      const nextAttempts = challenge.attemptsCount + 1;
      await tx
        .update(otpChallenges)
        .set({ attemptsCount: nextAttempts })
        .where(eq(otpChallenges.id, challenge.id));
      await this.audit.log(
        {
          actorUserId: params.actorUserId,
          actorRole: params.actorRole,
          action: 'CONSENT_OTP_VERIFY_FAILED',
          entityType: 'otp_challenge',
          entityId: challenge.id,
          afterJson: {
            purpose: BUYER_CONSENT_OTP_PURPOSE,
            attemptsCount: nextAttempts,
            projectId: params.projectId,
          },
          requestId: params.meta.requestId,
          ipAddress: params.meta.ipAddress,
        },
        tx,
      );
      return { ok: false, reason: 'invalid' };
    }

    await tx
      .update(otpChallenges)
      .set({ verifiedAt: now })
      .where(eq(otpChallenges.id, challenge.id));

    await this.audit.log(
      {
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: 'CONSENT_OTP_VERIFIED',
        entityType: 'otp_challenge',
        entityId: challenge.id,
        afterJson: {
          purpose: BUYER_CONSENT_OTP_PURPOSE,
          projectId: params.projectId,
          consentVersion: CONSENT_VERSION,
        },
        requestId: params.meta.requestId,
        ipAddress: params.meta.ipAddress,
      },
      tx,
    );

    return {
      ok: true,
      challengeId: challenge.id,
      language,
      purposeTextSnapshot: consentPurposeText(language),
      verifiedAt: now,
    };
  }
}
