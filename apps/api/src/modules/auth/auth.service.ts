import { Inject, Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import { and, eq, sql } from 'drizzle-orm';
import {
  normalizePhoneToE164,
  PARTNER_KIND_TO_ROLE,
  isAdminRole,
  maskEmailAddress,
  type AuthOtpPurpose,
  type AuthTokenResponse,
  type LoginResponse,
  type MfaChallengeResponse,
  type MfaEnrollResponse,
  type RegisterPartnerInput,
  type RegisterPartnerResponse,
  type SendOtpInput,
  type SendOtpResponse,
  type UserRole,
  type VerifyOtpInput,
} from '@propnexa/shared';
import { AppConfigService } from '../../config/app-config.service';
import { AppError } from '../../common/errors/app-error';
import { decryptField, encryptField } from '../../common/crypto/aes-gcm';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  cities,
  partnerProfiles,
  users,
  type UserRow,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { OtpService } from './otp.service';
import { RefreshSessionService, type SessionMeta } from './refresh-session.service';
import { TokenService } from './token.service';
import { TotpService } from './totp.service';
import { buildAuthUserDto, getUserById } from './user-mapper';

export type TokenResult = AuthTokenResponse & { refreshToken: string };
export type AuthSessionResult = TokenResult | MfaChallengeResponse;

@Injectable()
export class AuthService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
    private readonly otpService: OtpService,
    private readonly refreshSessions: RefreshSessionService,
    private readonly tokenService: TokenService,
    private readonly totpService: TotpService,
  ) {}

  async registerPartner(
    input: RegisterPartnerInput,
    meta: SessionMeta = {},
  ): Promise<RegisterPartnerResponse> {
    const email = input.email.trim().toLowerCase();

    const [city] = await this.db
      .select({ id: cities.id })
      .from(cities)
      .where(and(eq(cities.id, input.primaryCityId), eq(cities.isActive, true)))
      .limit(1);
    if (!city) {
      throw new AppError('VALIDATION_ERROR', 'Select a valid active primary city.', {
        field: 'primaryCityId',
      });
    }

    const [phoneExisting] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.phoneE164, input.phone))
      .limit(1);
    if (phoneExisting) {
      throw new AppError('VALIDATION_ERROR', 'An account already exists for this phone number.');
    }
    const [emailExisting] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (emailExisting) {
      throw new AppError('EMAIL_ALREADY_REGISTERED', 'An account already exists for this email address.', {
        field: 'email',
      });
    }

    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const role = PARTNER_KIND_TO_ROLE[input.partnerKind];

    let created: UserRow;
    try {
      created = await this.db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            email,
            phoneE164: input.phone,
            fullName: input.fullName,
            passwordHash,
            role,
            status: 'PENDING_VERIFICATION',
            emailVerifiedAt: null,
          })
          .returning();

        await tx.insert(partnerProfiles).values({
          userId: user.id,
          partnerKind: input.partnerKind,
          primaryCityId: input.primaryCityId,
          kycStatus: 'NOT_SUBMITTED',
          currentTierCache: 'STANDARD',
        });

        await this.audit.log(
          {
            actorUserId: user.id,
            actorRole: role,
            action: 'PARTNER_REGISTERED',
            entityType: 'user',
            entityId: user.id,
            afterJson: {
              role,
              partnerKind: input.partnerKind,
              primaryCityId: input.primaryCityId,
              maskedEmail: maskEmailAddress(email),
            },
            requestId: meta.requestId ?? null,
            ipAddress: meta.ipAddress ?? null,
          },
          tx,
        );
        return user;
      });
    } catch (error) {
      const pgError = error as {
        code?: string;
        constraint?: string;
        cause?: { code?: string; constraint?: string };
      };
      const pgCode = pgError?.code ?? pgError?.cause?.code;
      if (pgCode === '23505') {
        const constraint = pgError.constraint ?? pgError.cause?.constraint ?? '';
        if (constraint.includes('email')) {
          throw new AppError(
            'EMAIL_ALREADY_REGISTERED',
            'An account already exists for this email address.',
            { field: 'email' },
          );
        }
        throw new AppError('VALIDATION_ERROR', 'Phone number or email is already registered.');
      }
      throw error;
    }

    const otp = await this.otpService.sendEmailOtp(email, 'SIGNUP', meta);
    return {
      userId: created.id,
      phoneE164: created.phoneE164,
      maskedEmail: otp.maskedEmail,
      otp: {
        challengeId: otp.challengeId,
        expiresAt: otp.expiresAt,
        channel: 'EMAIL',
      },
    };
  }

  async sendOtp(input: SendOtpInput, meta: SessionMeta = {}): Promise<SendOtpResponse> {
    if (input.channel === 'PHONE') {
      return this.otpService.sendOtp(input.phone, input.purpose, meta);
    }
    return this.otpService.sendEmailOtp(input.email, input.purpose, meta);
  }

  async verifyOtp(input: VerifyOtpInput, meta: SessionMeta = {}): Promise<AuthSessionResult> {
    if (input.channel === 'PHONE') {
      return this.verifyPhoneOtp(input.phone, input.purpose, input.code, meta);
    }
    return this.verifyEmailOtp(input.email, input.purpose, input.code, meta);
  }

  private async verifyPhoneOtp(
    phoneE164: string,
    purpose: AuthOtpPurpose,
    code: string,
    meta: SessionMeta = {},
  ): Promise<AuthSessionResult> {
    const user = await this.otpService.verifyOtp(phoneE164, purpose, code, meta);

    if (purpose === 'SIGNUP') {
      if (user.status === 'PENDING_VERIFICATION') {
        await this.db
          .update(users)
          .set({ status: 'ACTIVE', updatedAt: new Date() })
          .where(eq(users.id, user.id));
        await this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          action: 'ACCOUNT_ACTIVATED',
          entityType: 'user',
          entityId: user.id,
          afterJson: { status: 'ACTIVE' },
          requestId: meta.requestId ?? null,
          ipAddress: meta.ipAddress ?? null,
        });
        user.status = 'ACTIVE';
      } else if (user.status !== 'ACTIVE') {
        throw new AppError('UNAUTHORIZED', 'Account is not active.');
      }
    }

    if (user.status !== 'ACTIVE') {
      throw new AppError('UNAUTHORIZED', 'Account is not active.');
    }

    if (isAdminRole(user.role)) {
      return this.issueAdminMfaChallenge(user, meta, 'OTP_LOGIN_MFA_CHALLENGE');
    }

    const tokens = await this.refreshSessions.createForUser(user, true, meta);
    await this.db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'OTP_LOGIN_SUCCESS',
      entityType: 'user',
      entityId: user.id,
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
    });
    const dto = await buildAuthUserDto(this.db, user, true);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user: dto };
  }

  private async verifyEmailOtp(
    emailInput: string,
    purpose: AuthOtpPurpose,
    code: string,
    meta: SessionMeta = {},
  ): Promise<AuthSessionResult> {
    const email = emailInput.trim().toLowerCase();
    const user = await this.otpService.verifyEmailOtp(email, purpose, code, meta);
    const now = new Date();

    if (purpose === 'SIGNUP') {
      if (user.status === 'PENDING_VERIFICATION') {
        await this.db
          .update(users)
          .set({ status: 'ACTIVE', emailVerifiedAt: now, updatedAt: now })
          .where(eq(users.id, user.id));
        await this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          action: 'ACCOUNT_ACTIVATED',
          entityType: 'user',
          entityId: user.id,
          afterJson: { status: 'ACTIVE', channel: 'EMAIL', maskedEmail: maskEmailAddress(email) },
          requestId: meta.requestId ?? null,
          ipAddress: meta.ipAddress ?? null,
        });
        user.status = 'ACTIVE';
        user.emailVerifiedAt = now;
      } else if (user.status === 'ACTIVE') {
        if (!user.emailVerifiedAt) {
          await this.db
            .update(users)
            .set({ emailVerifiedAt: now, updatedAt: now })
            .where(eq(users.id, user.id));
          user.emailVerifiedAt = now;
        }
      } else {
        throw new AppError('UNAUTHORIZED', 'Account is not active.');
      }
    } else if (user.status === 'PENDING_VERIFICATION') {
      // Proving control of the registered email satisfies the same requirement
      // as signup verification, so LOGIN OTP verification activates pending
      // accounts. Suspended/deleted accounts are never activated.
      await this.db
        .update(users)
        .set({
          status: 'ACTIVE',
          emailVerifiedAt: sql`COALESCE(${users.emailVerifiedAt}, NOW())`,
          updatedAt: now,
        })
        .where(eq(users.id, user.id));
      await this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'ACCOUNT_ACTIVATED',
        entityType: 'user',
        entityId: user.id,
        afterJson: { status: 'ACTIVE', channel: 'EMAIL', maskedEmail: maskEmailAddress(email) },
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
      });
      user.status = 'ACTIVE';
      user.emailVerifiedAt = user.emailVerifiedAt ?? now;
    } else if (user.status === 'ACTIVE') {
      await this.db
        .update(users)
        .set({
          emailVerifiedAt: sql`COALESCE(${users.emailVerifiedAt}, NOW())`,
          updatedAt: now,
        })
        .where(eq(users.id, user.id));
      user.emailVerifiedAt = user.emailVerifiedAt ?? now;
    } else {
      throw new AppError('UNAUTHORIZED', 'Account is not active.');
    }

    if (isAdminRole(user.role)) {
      return this.issueAdminMfaChallenge(user, meta, 'OTP_LOGIN_MFA_CHALLENGE');
    }

    const tokens = await this.refreshSessions.createForUser(user, true, meta);
    await this.db
      .update(users)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(eq(users.id, user.id));
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'EMAIL_OTP_LOGIN_SUCCESS',
      entityType: 'user',
      entityId: user.id,
      afterJson: { purpose, channel: 'EMAIL', maskedEmail: maskEmailAddress(email) },
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
    });
    const dto = await buildAuthUserDto(this.db, user, true);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user: dto };
  }

  async login(identifierInput: string, password: string, meta: SessionMeta = {}): Promise<AuthSessionResult> {
    const identifier = identifierInput.trim();
    let user: UserRow | undefined;
    if (identifier.includes('@')) {
      const email = identifier.toLowerCase();
      [user] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    } else {
      try {
        const phone = normalizePhoneToE164(identifier);
        [user] = await this.db.select().from(users).where(eq(users.phoneE164, phone)).limit(1);
      } catch {
        user = undefined;
      }
    }

    let passwordOk = false;
    if (user?.passwordHash) {
      try {
        passwordOk = await argon2.verify(user.passwordHash, password);
      } catch {
        passwordOk = false;
      }
    }

    if (!user || !passwordOk) {
      await this.audit.log({
        actorUserId: user?.id ?? null,
        actorRole: user?.role ?? null,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: user?.id ?? 'unknown',
        afterJson: { reason: 'invalid_credentials' },
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
      });
      throw new AppError('UNAUTHORIZED', 'Invalid email/phone or password.');
    }

    if (user.email && !user.emailVerifiedAt) {
      await this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: user.id,
        afterJson: {
          reason: 'email_verification_required',
          maskedEmail: maskEmailAddress(user.email),
        },
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
      });
      throw new AppError(
        'EMAIL_VERIFICATION_REQUIRED',
        'Verify your email address before signing in.',
        {
          email: user.email,
          maskedEmail: maskEmailAddress(user.email),
        },
      );
    }

    if (user.status !== 'ACTIVE') {
      await this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: user.id,
        afterJson: { reason: 'account_inactive' },
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
      });
      throw new AppError('UNAUTHORIZED', 'Account is not active.');
    }

    if (isAdminRole(user.role)) {
      return this.issueAdminMfaChallenge(user, meta, 'MFA_CHALLENGE_ISSUED');
    }

    const tokens = await this.refreshSessions.createForUser(user, true, meta);
    await this.db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      entityType: 'user',
      entityId: user.id,
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
    });
    const dto = await buildAuthUserDto(this.db, user, true);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user: dto };
  }

  private async issueAdminMfaChallenge(
    user: UserRow,
    meta: SessionMeta,
    auditAction: string,
  ): Promise<MfaChallengeResponse> {
    const enrollmentRequired = !user.totpEnabled;
    const tempMfaToken = await this.tokenService.signTempMfaToken({
      userId: user.id,
      role: user.role as UserRole,
      scope: enrollmentRequired ? 'mfa_enroll' : 'mfa_verify',
    });
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: auditAction,
      entityType: 'user',
      entityId: user.id,
      afterJson: { mfaEnrollmentRequired: enrollmentRequired },
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
    });
    return {
      mfaRequired: true,
      mfaEnrollmentRequired: enrollmentRequired,
      tempMfaToken,
    };
  }

  async enrollMfa(tempMfaToken: string, meta: SessionMeta = {}): Promise<MfaEnrollResponse> {
    const payload = await this.tokenService.verifyTempMfaToken(tempMfaToken, ['mfa_enroll']);
    const user = await getUserById(this.db, payload.sub);
    if (!user || user.status !== 'ACTIVE' || !isAdminRole(user.role)) {
      throw new AppError('FORBIDDEN_ROLE', 'Only active admin accounts can enroll TOTP MFA.');
    }
    if (user.totpEnabled) {
      throw new AppError('VALIDATION_ERROR', 'TOTP MFA is already enabled for this account.');
    }

    const secret = this.totpService.generateSecret();
    const encrypted = encryptField(secret, this.config.env.FIELD_ENCRYPTION_KEY);
    await this.db
      .update(users)
      .set({ totpSecretEncrypted: encrypted, totpEnabled: false, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    const label = user.email ?? user.phoneE164;
    const otpauthUrl = this.totpService.buildUri(label, secret, this.config.totpIssuer);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'MFA_ENROLL_STARTED',
      entityType: 'user',
      entityId: user.id,
      afterJson: { totpEnabled: false },
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
    });
    return { secret, otpauthUrl };
  }

  async verifyMfa(
    tempMfaToken: string,
    code: string,
    meta: SessionMeta = {},
  ): Promise<TokenResult> {
    const payload = await this.tokenService.verifyTempMfaToken(tempMfaToken, [
      'mfa_verify',
      'mfa_enroll',
    ]);
    const user = await getUserById(this.db, payload.sub);
    if (!user || user.status !== 'ACTIVE' || !isAdminRole(user.role)) {
      throw new AppError('UNAUTHORIZED', 'Invalid MFA challenge.');
    }
    if (!user.totpSecretEncrypted) {
      throw new AppError('MFA_REQUIRED', 'TOTP enrollment is required before verification.');
    }

    let secret: string;
    try {
      secret = decryptField(user.totpSecretEncrypted, this.config.env.FIELD_ENCRYPTION_KEY);
    } catch {
      throw new AppError('INTERNAL_ERROR', 'Unable to read MFA configuration.');
    }
    const valid = await this.totpService.verifyCode(secret, code);
    if (!valid) {
      await this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'MFA_VERIFY_FAILED',
        entityType: 'user',
        entityId: user.id,
        afterJson: { reason: 'invalid_totp' },
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
      });
      throw new AppError('MFA_REQUIRED', 'Invalid TOTP code.');
    }

    if (!user.totpEnabled) {
      await this.db
        .update(users)
        .set({ totpEnabled: true, updatedAt: new Date() })
        .where(eq(users.id, user.id));
      user.totpEnabled = true;
    }
    await this.db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    const tokens = await this.refreshSessions.createForUser(user, true, meta);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'MFA_VERIFIED',
      entityType: 'user',
      entityId: user.id,
      afterJson: { mfaVerified: true },
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
    });
    const dto = await buildAuthUserDto(this.db, user, true);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user: dto };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: SessionMeta = {},
  ): Promise<TokenResult> {
    const rotated = await this.refreshSessions.rotate(rawRefreshToken, meta);
    const user = rotated.user;
    const mfaVerified = isAdminRole(user.role) ? user.totpEnabled : true;
    const dto = await buildAuthUserDto(this.db, user, mfaVerified);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'REFRESH_ROTATED',
      entityType: 'user',
      entityId: user.id,
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
    });
    return {
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      user: dto,
    };
  }

  async logout(rawRefreshToken: string | undefined, meta: SessionMeta = {}): Promise<{ ok: true }> {
    const result = await this.refreshSessions.revokeByRawToken(rawRefreshToken);
    if (result.userId) {
      const user = await getUserById(this.db, result.userId);
      await this.audit.log({
        actorUserId: result.userId,
        actorRole: user?.role ?? null,
        action: 'LOGOUT',
        entityType: 'user',
        entityId: result.userId,
        requestId: meta.requestId ?? null,
        ipAddress: meta.ipAddress ?? null,
      });
    }
    return { ok: true };
  }

  async me(userId: string, mfaVerified: boolean) {
    const user = await getUserById(this.db, userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new AppError('UNAUTHORIZED', 'Account is not active.');
    }
    const dto = await buildAuthUserDto(this.db, user, mfaVerified);
    return { user: dto };
  }
}
