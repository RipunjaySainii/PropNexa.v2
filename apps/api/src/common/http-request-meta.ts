import type { Request } from 'express';

export interface RequestAuditMeta {
  requestId: string | null;
  ipAddress: string | null;
}

export function getRequestAuditMeta(req: Request & { requestId?: string }): RequestAuditMeta {
  return {
    requestId: req.requestId ?? null,
    ipAddress: req.ip ?? null,
  };
}
