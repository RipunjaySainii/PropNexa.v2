import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AppConfigService } from '../../config/app-config.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AppError } from '../errors/app-error';
import type {
  AuthenticatedRequest,
  JwtPayload,
} from '../types/authenticated-request';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly config: AppConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.header('authorization');
    if (!header || !header.startsWith('Bearer ')) {
      throw new AppError('UNAUTHORIZED', 'Authentication is required.');
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError('UNAUTHORIZED', 'Authentication is required.');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.config.env.JWT_ACCESS_SECRET,
      });
    } catch {
      throw new AppError('UNAUTHORIZED', 'Invalid or expired access token.');
    }

    if (!payload.sub || (payload.typ !== 'access' && payload.typ !== 'mfa')) {
      throw new AppError('UNAUTHORIZED', 'Invalid access token.');
    }

    request.user = {
      userId: payload.sub,
      role: payload.role,
      mfaVerified: payload.typ === 'access' && payload.mfa_verified === true,
      tokenType: payload.typ,
      mfaScope: payload.scope,
      sid: payload.sid,
    };
    return true;
  }
}
