import type { Request } from 'express';
import type { UserRole } from '@propnexa/shared';

export interface JwtPayload {
  sub: string;
  role: UserRole;
  mfa_verified?: boolean;
  sid?: string;
  typ: 'access' | 'mfa';
  scope?: 'mfa_verify' | 'mfa_enroll';
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  userId: string;
  role: UserRole;
  mfaVerified: boolean;
  tokenType: 'access' | 'mfa';
  mfaScope?: 'mfa_verify' | 'mfa_enroll';
  sid?: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  requestId: string;
}
