import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import {
  isAdminRole,
  maskEmailAddress,
  type AuthOtpPurpose,
  type SendEmailOtpResponse,
  type SendOtpResponse,
} from '@propnexa/shared';
import { AppConfigService } from '../../config/app-config.service';
import { AppError } from '../../common/errors/app-error';
import {
  generateOtpCode,
  hashOtpCode,
  timingSafeEqualHex,
} from '../../common/crypto/token-hash';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import { otpChallenges, users, type UserRow } from '../../db/schema';
import { EMAIL_SENDER, type EmailSender } from '../../adapters/email/email-sender';
import { OTP_SENDER, type OtpSender } from '../../adapters/otp/otp-sender';
import { AuditService } from '../audit/audit.service';
import type { SessionMeta } from './refresh-session.service';

export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_PHONE_WINDOW_LIMIT = 3;
export const OTP_PHONE_WINDOW_MINUTES = 10;
export const OTP_EMAIL_WINDOW_LIMIT = 3;
export const OTP_EMAIL_WINDOW_MINUTES = 10;

@Injectable()
export class OtpService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(OTP_SENDER) private readonly otpSender: OtpSender,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {}

  async sendOtp(
    phoneE164: string,
    purpose: AuthOtpPurpose,
    meta: SessionMeta = {},
  ): Promise<SendOtpResponse> {
    const [user] = await this.db.select().from(users).where(eq(users.phoneE164, phoneE164)).limit(1);
    if (purpose === 'SIGNUP') {
      if (!user) {
        throw new AppError('NOT_FOUND', 'No pending partner registration was found for this phone.');
      }
      if (user.role === 'OPS_ADMIN' || user.role === 'SUPER_ADMIN') {
        throw new AppError('FORBIDDEN_ROLE', 'Admin accounts use password and TOTP login.');
      }
    } else {
      if (!user || user.status !== 'ACTIVE') {
        throw new AppError('UNAUTHORIZED', 'Invalid login identifier.');
      }
    }

    const cutoff = new Date(Date.now() - OTP_PHONE_WINDOW_MINUTES * 60 * 1000);
    const [countRow] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(otpChallenges)
      .where(
        and(
          eq(otpChallenges.phoneE164, phoneE164),
          gte(otpChallenges.createdAt, cutoff),
        ),
      );
    if (Number(countRow?.value ?? 0) >= OTP_PHONE_WINDOW_LIMIT) {
      throw new AppError(
        'RATE_LIMITED',
        'Too many OTP requests. Try again later.',
        { maxPerWindow: OTP_PHONE_WINDOW_LIMIT, windowMinutes: OTP_PHONE_WINDOW_MINUTES },
      );
    }

    const code = generateOtpCode();
    const codeHash = hashOtpCode({
      pepper: this.config.env.PHONE_HASH_PEPPER,
      purpose,
      phoneE164,
      code,
    });
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    const challenge = await this.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(otpChallenges)
        .values({
          purpose,
          phoneE164,
          codeHash,
          contextRefType: 'user',
          contextRefId: user.id,
          maxAttempts: OTP_MAX_ATTEMPTS,
          expiresAt,
        })
        .returning({ id: otpChallenges.id, expiresAt: otpChallenges.expiresAt });

      await this.audit.log(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'OTP_SENT',
          entityType: 'otp_challenge',
          entityId: inserted.id,
          afterJson: { purpose, expiresAt: expiresAt.toISOString() },
          requestId: meta.requestId ?? null,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );
      return inserted;
    });

    await this.otpSender.sendOtp({ phoneE164, purpose, code, expiresAt });

    return {
      challengeId: challenge.id,
      expiresAt: challenge.expiresAt.toISOString(),
    };
  }

  async verifyOtp(
    phoneE164: string,
    purpose: AuthOtpPurpose,
    code: string,
    meta: SessionMeta = {},
  ): Promise<UserRow> {
    const expectedHash = hashOtpCode({
      pepper: this.config.env.PHONE_HASH_PEPPER,
      purpose,
      phoneE164,
      code,
    });
    const now = new Date();

    type VerifyOutcome =
      | { ok: true; userId: string; challengeId: string }
      | { ok: false; reason: 'invalid' | 'expired' | 'missing' | 'max_attempts' };

    const outcome = await this.db.transaction(async (tx): Promise<VerifyOutcome> => {
      const [challenge] = await tx
        .select()
        .from(otpChallenges)
        .where(
          and(
            eq(otpChallenges.phoneE164, phoneE164),
            eq(otpChallenges.purpose, purpose),
            isNull(otpChallenges.verifiedAt),
          ),
        )
        .orderBy(desc(otpChallenges.createdAt))
        .limit(1)
        .for('update');

      if (!challenge) return { ok: false, reason: 'missing' };
      if (challenge.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'expired' };
      if (challenge.attemptsCount >= challenge.maxAttempts) {
        return { ok: false, reason: 'max_attempts' };
      }

      const matches = timingSafeEqualHex(expectedHash, challenge.codeHash);
      if (!matches) {
        const nextAttempts = challenge.attemptsCount + 1;
        await tx
          .update(otpChallenges)
          .set({ attemptsCount: nextAttempts })
          .where(eq(otpChallenges.id, challenge.id));
        await this.audit.log(
          {
            actorUserId: challenge.contextRefId ?? null,
            actorRole: null,
            action: 'OTP_VERIFY_FAILED',
            entityType: 'otp_challenge',
            entityId: challenge.id,
            afterJson: { purpose, attemptsCount: nextAttempts },
            requestId: meta.requestId ?? null,
            ipAddress: meta.ipAddress ?? null,
          },
          tx,
        );
        return { ok: false, reason: 'invalid' };
      }

      await tx
        .update(otpChallenges)
        .set({ verifiedAt: now })
        .where(eq(otpChallenges.id, challenge.id));

      const userId = challenge.contextRefId;
      if (!userId) return { ok: false, reason: 'missing' };

      await this.audit.log(
        {
          actorUserId: userId,
          actorRole: null,
          action: 'OTP_VERIFIED',
          entityType: 'otp_challenge',
          entityId: challenge.id,
          afterJson: { purpose },
          requestId: meta.requestId ?? null,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );
      return { ok: true, userId, challengeId: challenge.id };
    });

    if (!outcome.ok) {
      if (outcome.reason === 'max_attempts') {
        throw new AppError('RATE_LIMITED', 'Maximum OTP verification attempts exceeded.');
      }
      if (outcome.reason === 'expired') {
        throw new AppError('CONSENT_OTP_INVALID', 'OTP has expired. Request a new code.');
      }
      if (outcome.reason === 'invalid') {
        throw new AppError('CONSENT_OTP_INVALID', 'Invalid OTP code.');
      }
      throw new AppError('CONSENT_OTP_INVALID', 'OTP challenge not found.');
    }

    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, outcome.userId))
      .limit(1);
    if (!user) {
      throw new AppError('CONSENT_OTP_INVALID', 'Account for this OTP no longer exists.');
    }
    return user;
  }

  async sendEmailOtp(
    emailInput: string,
    purpose: AuthOtpPurpose,
    meta: SessionMeta = {},
  ): Promise<SendEmailOtpResponse> {
    const email = emailInput.trim().toLowerCase();
    const maskedEmail = maskEmailAddress(email);
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (purpose === 'SIGNUP') {
      if (!user) {
        throw new AppError(
          'NOT_FOUND',
          'No pending partner registration was found for this email.',
        );
      }
      if (isAdminRole(user.role)) {
        throw new AppError('FORBIDDEN_ROLE', 'Admin accounts use password and TOTP login.');
      }
    } else {
      // Enumeration-safe sign-in: unknown, suspended, or deleted accounts get
      // the same accepted response without creating a challenge or sending mail.
      const canReceiveLoginCode =
        user && (user.status === 'ACTIVE' || user.status === 'PENDING_VERIFICATION');
      if (!canReceiveLoginCode) {
        return {
          challengeId: randomUUID(),
          expiresAt: new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000).toISOString(),
          maskedEmail,
        };
      }
    }

    if (!user) {
      throw new AppError(
        'NOT_FOUND',
        'No pending partner registration was found for this email.',
      );
    }

    const cutoff = new Date(Date.now() - OTP_EMAIL_WINDOW_MINUTES * 60 * 1000);
    const [countRow] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(otpChallenges)
      .where(
        and(
          eq(otpChallenges.channel, 'EMAIL'),
          eq(otpChallenges.email, email),
          gte(otpChallenges.createdAt, cutoff),
        ),
      );
    if (Number(countRow?.value ?? 0) >= OTP_EMAIL_WINDOW_LIMIT) {
      throw new AppError('RATE_LIMITED', 'Too many OTP requests. Try again later.', {
        maxPerWindow: OTP_EMAIL_WINDOW_LIMIT,
        windowMinutes: OTP_EMAIL_WINDOW_MINUTES,
      });
    }

    const code = generateOtpCode();
    const codeHash = hashOtpCode({
      pepper: this.config.env.PHONE_HASH_PEPPER,
      purpose,
      email,
      code,
    });
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    const challenge = await this.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(otpChallenges)
        .values({
          purpose,
          channel: 'EMAIL',
          email,
          codeHash,
          contextRefType: 'user',
          contextRefId: user.id,
          maxAttempts: OTP_MAX_ATTEMPTS,
          expiresAt,
        })
        .returning({ id: otpChallenges.id, expiresAt: otpChallenges.expiresAt });

      await this.audit.log(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'EMAIL_OTP_SENT',
          entityType: 'otp_challenge',
          entityId: inserted.id,
          afterJson: {
            purpose,
            channel: 'EMAIL',
            maskedEmail,
            expiresAt: expiresAt.toISOString(),
          },
          requestId: meta.requestId ?? null,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );
      return inserted;
    });

    await this.emailSender.sendOtp({ email, purpose, code, expiresAt: challenge.expiresAt });

    return {
      challengeId: challenge.id,
      expiresAt: challenge.expiresAt.toISOString(),
      maskedEmail,
    };
  }

  async verifyEmailOtp(
    emailInput: string,
    purpose: AuthOtpPurpose,
    code: string,
    meta: SessionMeta = {},
  ): Promise<UserRow> {
    const email = emailInput.trim().toLowerCase();
    const maskedEmail = maskEmailAddress(email);
    const expectedHash = hashOtpCode({
      pepper: this.config.env.PHONE_HASH_PEPPER,
      purpose,
      email,
      code,
    });
    const now = new Date();

    type VerifyOutcome =
      | { ok: true; userId: string; challengeId: string }
      | { ok: false; reason: 'invalid' | 'expired' | 'missing' | 'max_attempts' };

    const outcome = await this.db.transaction(async (tx): Promise<VerifyOutcome> => {
      const [challenge] = await tx
        .select()
        .from(otpChallenges)
        .where(
          and(
            eq(otpChallenges.channel, 'EMAIL'),
            eq(otpChallenges.email, email),
            eq(otpChallenges.purpose, purpose),
            isNull(otpChallenges.verifiedAt),
          ),
        )
        .orderBy(desc(otpChallenges.createdAt))
        .limit(1)
        .for('update');

      if (!challenge) return { ok: false, reason: 'missing' };
      if (challenge.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'expired' };
      if (challenge.attemptsCount >= challenge.maxAttempts) {
        return { ok: false, reason: 'max_attempts' };
      }

      const matches = timingSafeEqualHex(expectedHash, challenge.codeHash);
      if (!matches) {
        const nextAttempts = challenge.attemptsCount + 1;
        await tx
          .update(otpChallenges)
          .set({ attemptsCount: nextAttempts })
          .where(eq(otpChallenges.id, challenge.id));
        await this.audit.log(
          {
            actorUserId: challenge.contextRefId ?? null,
            actorRole: null,
            action: 'EMAIL_OTP_VERIFY_FAILED',
            entityType: 'otp_challenge',
            entityId: challenge.id,
            afterJson: {
              purpose,
              channel: 'EMAIL',
              maskedEmail,
              attemptsCount: nextAttempts,
            },
            requestId: meta.requestId ?? null,
            ipAddress: meta.ipAddress ?? null,
          },
          tx,
        );
        return { ok: false, reason: 'invalid' };
      }

      await tx
        .update(otpChallenges)
        .set({ verifiedAt: now })
        .where(eq(otpChallenges.id, challenge.id));

      const userId = challenge.contextRefId;
      if (!userId) return { ok: false, reason: 'missing' };

      await this.audit.log(
        {
          actorUserId: userId,
          actorRole: null,
          action: 'EMAIL_OTP_VERIFIED',
          entityType: 'otp_challenge',
          entityId: challenge.id,
          afterJson: { purpose, channel: 'EMAIL', maskedEmail },
          requestId: meta.requestId ?? null,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );
      return { ok: true, userId, challengeId: challenge.id };
    });

    if (!outcome.ok) {
      if (outcome.reason === 'max_attempts') {
        throw new AppError('RATE_LIMITED', 'Maximum OTP verification attempts exceeded.');
      }
      if (outcome.reason === 'expired') {
        throw new AppError('CONSENT_OTP_INVALID', 'OTP has expired. Request a new code.');
      }
      if (outcome.reason === 'invalid') {
        throw new AppError('CONSENT_OTP_INVALID', 'Invalid OTP code.');
      }
      throw new AppError('CONSENT_OTP_INVALID', 'OTP challenge not found.');
    }

    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, outcome.userId))
      .limit(1);
    if (!user) {
      throw new AppError('CONSENT_OTP_INVALID', 'Account for this OTP no longer exists.');
    }
    return user;
  }
}
