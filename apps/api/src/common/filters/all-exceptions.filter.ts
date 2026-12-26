import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import type { ErrorCode } from '@propnexa/shared';
import { AppError } from '../errors/app-error';

interface ErrorBody {
  status: number;
  code: ErrorCode;
  message: string;
  details: Record<string, unknown>;
}

interface PgLikeError {
  code?: string;
  constraint?: string;
  detail?: string;
  status?: number;
  message?: string;
  cause?: unknown;
}

function findPgError(value: unknown, depth = 0): PgLikeError | null {
  if (!value || typeof value !== 'object' || depth > 4) return null;
  const candidate = value as PgLikeError;
  if (typeof candidate.code === 'string' && /^[0-9A-Z]{5}$/.test(candidate.code)) {
    return candidate;
  }
  if (candidate.cause) return findPgError(candidate.cause, depth + 1);
  return null;
}

function mapException(exception: unknown): ErrorBody {
  if (exception instanceof AppError) {
    return {
      status: exception.status,
      code: exception.code,
      message: exception.message,
      details: exception.details,
    };
  }

  if (exception instanceof ZodError) {
    return {
      status: HttpStatus.BAD_REQUEST,
      code: 'VALIDATION_ERROR',
      message: 'Request payload failed validation.',
      details: {
        issues: exception.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    };
  }

  const pgError = findPgError(exception);
  if (pgError?.code) {
    if (pgError.code === '55000') {
      return {
        status: HttpStatus.CONFLICT,
        code: 'IMMUTABLE_RESOURCE',
        message: 'This resource is immutable and cannot be modified.',
        details: {},
      };
    }
    if (pgError.code === '23505') {
      const constraint = pgError.constraint ?? '';
      if (constraint.includes('uq_active_lead_per_project_buyer')) {
        return {
          status: HttpStatus.CONFLICT,
          code: 'DUPLICATE_ACTIVE_LEAD',
          message: 'An active lead already exists for this buyer on the selected project.',
          details: {},
        };
      }
      if (constraint.includes('idempotency_key')) {
        return {
          status: HttpStatus.CONFLICT,
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'A record with this idempotency key already exists.',
          details: {},
        };
      }
      if (constraint.includes('uq_booking_payment_proof_utr_active')) {
        return {
          status: HttpStatus.CONFLICT,
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'An active payment proof with this UTR reference already exists.',
          details: {},
        };
      }
      return {
        status: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_ERROR',
        message: 'A record with these unique values already exists.',
        details: {},
      };
    }
    if (pgError.code === '23514' || pgError.code === '23503' || pgError.code === '22P02') {
      return {
        status: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_ERROR',
        message: 'The request violates a data constraint.',
        details: {},
      };
    }
  }

  // Multer / body-parser payload errors
  const maybeSyntax = exception as { type?: string; status?: number; code?: string } | null;
  if (maybeSyntax && maybeSyntax.type === 'entity.parse.failed') {
    return {
      status: HttpStatus.BAD_REQUEST,
      code: 'VALIDATION_ERROR',
      message: 'Malformed JSON request body.',
      details: {},
    };
  }
  if (
    maybeSyntax &&
    (maybeSyntax.code === 'LIMIT_FILE_SIZE' ||
      maybeSyntax.type === 'entity.too.large' ||
      maybeSyntax.status === HttpStatus.PAYLOAD_TOO_LARGE)
  ) {
    return {
      status: HttpStatus.PAYLOAD_TOO_LARGE,
      code: 'VALIDATION_ERROR',
      message: 'Uploaded payload exceeds the 10 MB limit.',
      details: {},
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const response = exception.getResponse();
    const responseMessage =
      typeof response === 'string'
        ? response
        : typeof response === 'object' && response !== null && 'message' in response
          ? String((response as { message: unknown }).message)
          : exception.message;
    const safeMessage =
      status >= 500 ? 'An unexpected error occurred.' : responseMessage || 'Request failed.';
    if (status === HttpStatus.BAD_REQUEST) {
      return { status, code: 'VALIDATION_ERROR', message: safeMessage, details: {} };
    }
    if (status === HttpStatus.PAYLOAD_TOO_LARGE) {
      return {
        status,
        code: 'VALIDATION_ERROR',
        message: 'Uploaded payload exceeds the 10 MB limit.',
        details: {},
      };
    }
    if (status === HttpStatus.UNAUTHORIZED) {
      return { status, code: 'UNAUTHORIZED', message: safeMessage, details: {} };
    }
    if (status === HttpStatus.FORBIDDEN) {
      return { status, code: 'FORBIDDEN_ROLE', message: safeMessage, details: {} };
    }
    if (status === HttpStatus.NOT_FOUND) {
      return { status, code: 'NOT_FOUND', message: 'The requested resource was not found.', details: {} };
    }
    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      return { status, code: 'RATE_LIMITED', message: 'Too many requests.', details: {} };
    }
    return {
      status: status >= 400 && status < 600 ? status : 500,
      code: status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_ERROR',
      message: safeMessage,
      details: {},
    };
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred.',
    details: {},
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly errorWebhookUrl?: string) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { requestId?: string }>();
    const res = ctx.getResponse<Response>();
    const requestId = req.requestId ?? 'req_unavailable';
    const mapped = mapException(exception);

    if (mapped.status >= 500 && !(exception instanceof AppError)) {
      const path = (req.originalUrl ?? req.url ?? '').split('?')[0];
      this.logger.error(
        JSON.stringify({
          event: 'unhandled_exception',
          requestId,
          method: req.method,
          path,
          statusCode: mapped.status,
          code: mapped.code,
          errorName: exception instanceof Error ? exception.name : 'UnknownError',
        }),
        exception instanceof Error ? exception.stack : String(exception),
      );

      if (this.errorWebhookUrl) {
        void fetch(this.errorWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            service: 'propnexa-api',
            event: 'unhandled_exception',
            requestId,
            method: req.method,
            path,
            statusCode: mapped.status,
            code: mapped.code,
            message: exception instanceof Error ? exception.message : String(exception),
            timestamp: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(3000),
        }).catch((err) => {
          this.logger.warn(`Error webhook delivery failed: ${String(err)}`);
        });
      }
    }

    if (res.headersSent) return;
    res.setHeader('X-Request-Id', requestId);
    res.status(mapped.status).json({
      error: {
        code: mapped.code,
        message: mapped.message,
        details: mapped.details,
        requestId,
      },
    });
  }
}
