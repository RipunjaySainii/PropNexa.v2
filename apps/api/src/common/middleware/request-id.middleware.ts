import crypto from 'node:crypto';
import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { AppConfigService } from '../../config/app-config.service';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HttpAccess');

  constructor(private readonly config?: AppConfigService) {}

  use(req: Request & { requestId?: string }, res: Response, next: NextFunction): void {
    const incoming = req.header('x-request-id');
    const requestId =
      incoming && /^[A-Za-z0-9_\-.]{8,64}$/.test(incoming)
        ? incoming
        : `req_${crypto.randomUUID()}`;
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const shouldLog =
      this.config?.env.STRUCTURED_LOGS === true || this.config?.isProduction === true;
    if (shouldLog) {
      const startedAt = process.hrtime.bigint();
      res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
        const path = (req.originalUrl ?? req.url).split('?')[0];
        this.logger.log(
          JSON.stringify({
            event: 'http_request',
            requestId,
            method: req.method,
            path,
            statusCode: res.statusCode,
            durationMs: Math.round(durationMs * 100) / 100,
            ip: req.ip ?? null,
          }),
        );
      });
    }

    next();
  }
}
