import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  PARTNER_ROLES,
  partnerLedgerListQuerySchema,
  type PartnerLedgerListQueryInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { LedgerService } from './ledger.service';

@Controller('partner/ledger')
@Roles(...PARTNER_ROLES)
export class PartnerLedgerController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get()
  listLedger(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(partnerLedgerListQuerySchema))
    query: PartnerLedgerListQueryInput,
  ) {
    return this.ledgerService.listPartnerLedger(req.user!.userId, query);
  }

  @Get('export.csv')
  async exportCsv(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.ledgerService.exportPartnerLedgerCsv(req.user!.userId);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="propnexa-commission-statement-${date}.csv"`,
    );
    return csv;
  }
}
