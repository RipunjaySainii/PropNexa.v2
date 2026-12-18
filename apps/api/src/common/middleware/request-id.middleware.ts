import crypto from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request & { requestId?: string }, res: Response, next: NextFunction): void {
    const incoming = req.header('x-request-id');
    const requestId =
      incoming && /^[A-Za-z0-9_\-.]{8,64}$/.test(incoming)
        ? incoming
        : `req_${crypto.randomUUID()}`;
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  }
}
