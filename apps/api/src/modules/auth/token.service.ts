import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { UserRole } from '@propnexa/shared';
import { AppConfigService } from '../../config/app-config.service';
import { AppError } from '../../common/errors/app-error';
import type { JwtPayload } from '../../common/types/authenticated-request';

@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: AppConfigService,
  ) {}

  async signAccessToken(input: {
    userId: string;
    role: UserRole;
    sessionId: string;
    mfaVerified: boolean;
  }): Promise<string> {
    return this.jwtService.signAsync(
      {
        sub: input.userId,
        role: input.role,
        mfa_verified: input.mfaVerified,
        sid: input.sessionId,
        typ: 'access',
      },
      {
        secret: this.config.env.JWT_ACCESS_SECRET,
        expiresIn: this.config.accessTtlSeconds,
      },
    );
  }

  async signTempMfaToken(input: {
    userId: string;
    role: UserRole;
    scope: 'mfa_verify' | 'mfa_enroll';
  }): Promise<string> {
    return this.jwtService.signAsync(
      {
        sub: input.userId,
        role: input.role,
        mfa_verified: false,
        typ: 'mfa',
        scope: input.scope,
      },
      {
        secret: this.config.env.JWT_ACCESS_SECRET,
        expiresIn: 300,
      },
    );
  }

  async verifyTempMfaToken(
    token: string,
    allowedScopes: Array<'mfa_verify' | 'mfa_enroll'>,
  ): Promise<JwtPayload> {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.config.env.JWT_ACCESS_SECRET,
      });
    } catch {
      throw new AppError('UNAUTHORIZED', 'Invalid or expired MFA token.');
    }
    if (
      payload.typ !== 'mfa' ||
      !payload.sub ||
      !payload.scope ||
      !allowedScopes.includes(payload.scope)
    ) {
      throw new AppError('UNAUTHORIZED', 'Invalid or expired MFA token.');
    }
    return payload;
  }
}
