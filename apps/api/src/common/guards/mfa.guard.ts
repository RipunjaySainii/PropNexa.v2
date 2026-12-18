import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { REQUIRE_MFA_KEY } from '../decorators/require-mfa.decorator';
import { AppError } from '../errors/app-error';
import type { AuthenticatedRequest } from '../types/authenticated-request';

@Injectable()
export class MfaGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) {
      throw new AppError('UNAUTHORIZED', 'Authentication is required.');
    }

    const explicitlyRequired = this.reflector.getAllAndOverride<boolean>(REQUIRE_MFA_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const rawPath = (request.originalUrl ?? request.url ?? '').split('?')[0];
    const isAdminRoute = /(^|\/)admin(\/|$)/.test(rawPath);
    const requiresMfa = explicitlyRequired || isAdminRoute;

    // Temporary MFA/enrollment tokens are never accepted as session tokens.
    if (user.tokenType !== 'access') {
      throw new AppError('MFA_REQUIRED', 'Complete TOTP verification to continue.');
    }
    if (requiresMfa && !user.mfaVerified) {
      throw new AppError('MFA_REQUIRED', 'Complete TOTP verification to continue.');
    }
    return true;
  }
}
