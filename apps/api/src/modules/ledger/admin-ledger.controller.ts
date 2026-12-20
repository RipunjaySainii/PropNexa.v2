import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  ADMIN_ROLES,
  adminLedgerListQuerySchema,
  manualLedgerEntrySchema,
  type AdminLedgerListQueryInput,
  type ManualLedgerEntryInput,
} from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { LedgerService } from './ledger.service';

@Controller('admin/ledger')
@Roles(...ADMIN_ROLES)
@RequireMfa()
export class AdminLedgerController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get()
  listLedger(
    @Query(new ZodValidationPipe(adminLedgerListQuerySchema))
    query: AdminLedgerListQueryInput,
  ) {
    return this.ledgerService.listAdminLedger(query);
  }

  @Post('entries')
  @HttpCode(201)
  appendEntry(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(manualLedgerEntrySchema)) body: ManualLedgerEntryInput,
  ) {
    return this.ledgerService.appendManualEntry(
      req.user!,
      body,
      getRequestAuditMeta(req),
    );
  }
}
