import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  loginSchema,
  mfaVerifySchema,
  registerPartnerSchema,
  sendOtpSchema,
  verifyOtpSchema,
  type LoginInput,
  type MfaVerifyInput,
  type RegisterPartnerInput,
  type SendOtpInput,
  type VerifyOtpInput,
} from '@propnexa/shared';
import { Throttle } from '@nestjs/throttler';
import { AppConfigService } from '../../config/app-config.service';
import { Public } from '../../common/decorators/public.decorator';
import { authRateLimit, authSensitiveRateLimit } from '../../common/throttling/rate-limit';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { AuthService } from './auth.service';
import type { SessionMeta } from './refresh-session.service';

export const REFRESH_COOKIE_NAME = 'pnx_refresh';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

function requestMeta(req: Request & { requestId?: string }): SessionMeta {
  return {
    requestId: req.requestId ?? null,
    ipAddress: req.ip ?? null,
    userAgent: req.header('user-agent') ?? null,
  };
}

@Controller('auth')
@UseGuards(ThrottlerGuard)
@Throttle(authRateLimit)
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: AppConfigService,
  ) {}

  private setRefreshCookie(res: Response, token: string): void {
    res.cookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
      maxAge: this.config.refreshTtlMs,
    });
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
    });
  }

  private respondWithSession(res: Response, result: unknown) {
    const candidate = result as {
      accessToken?: string;
      refreshToken?: string;
      user?: unknown;
      mfaRequired?: boolean;
    };
    if (candidate.refreshToken) {
      this.setRefreshCookie(res, candidate.refreshToken);
      const { refreshToken: _refreshToken, ...body } = candidate;
      return body;
    }
    return result;
  }

  @Public()
  @Post('register/partner')
  @Throttle(authSensitiveRateLimit)
  @HttpCode(201)
  async registerPartner(
    @Body(new ZodValidationPipe(registerPartnerSchema)) body: RegisterPartnerInput,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.authService.registerPartner(body, requestMeta(req));
  }

  @Public()
  @Post('otp/send')
  @Throttle(authSensitiveRateLimit)
  @HttpCode(200)
  async sendOtp(
    @Body(new ZodValidationPipe(sendOtpSchema)) body: SendOtpInput,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.authService.sendOtp(body.phone, body.purpose, requestMeta(req));
  }

  @Public()
  @Post('otp/verify')
  @Throttle(authSensitiveRateLimit)
  @HttpCode(200)
  async verifyOtp(
    @Body(new ZodValidationPipe(verifyOtpSchema)) body: VerifyOtpInput,
    @Req() req: Request & { requestId?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyOtp(
      body.phone,
      body.purpose,
      body.code,
      requestMeta(req),
    );
    return this.respondWithSession(res, result);
  }

  @Public()
  @Post('login')
  @Throttle(authSensitiveRateLimit)
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: Request & { requestId?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      body.identifier,
      body.password,
      requestMeta(req),
    );
    return this.respondWithSession(res, result);
  }

  @Public()
  @Post('mfa/enroll')
  @Throttle(authSensitiveRateLimit)
  @HttpCode(200)
  async enrollMfa(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
    @Req() req: Request & { requestId?: string },
  ) {
    let token = '';
    if (authorization?.startsWith('Bearer ')) {
      token = authorization.slice('Bearer '.length).trim();
    } else if (
      body &&
      typeof body === 'object' &&
      'tempMfaToken' in body &&
      typeof (body as { tempMfaToken: unknown }).tempMfaToken === 'string'
    ) {
      token = (body as { tempMfaToken: string }).tempMfaToken;
    }
    return this.authService.enrollMfa(token, requestMeta(req));
  }

  @Public()
  @Post('mfa/verify')
  @Throttle(authSensitiveRateLimit)
  @HttpCode(200)
  async verifyMfa(
    @Body(new ZodValidationPipe(mfaVerifySchema)) body: MfaVerifyInput,
    @Req() req: Request & { requestId?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyMfa(
      body.tempMfaToken,
      body.code,
      requestMeta(req),
    );
    return this.respondWithSession(res, result);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request & { requestId?: string; cookies?: Record<string, string> },
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[REFRESH_COOKIE_NAME];
    try {
      const result = await this.authService.refresh(raw, requestMeta(req));
      return this.respondWithSession(res, result);
    } catch (error) {
      this.clearRefreshCookie(res);
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() req: Request & { requestId?: string; cookies?: Record<string, string> },
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[REFRESH_COOKIE_NAME];
    const result = await this.authService.logout(raw, requestMeta(req));
    this.clearRefreshCookie(res);
    return result;
  }

  @Get('me')
  async me(@Req() req: AuthenticatedRequest) {
    return this.authService.me(req.user!.userId, req.user!.mfaVerified);
  }
}
