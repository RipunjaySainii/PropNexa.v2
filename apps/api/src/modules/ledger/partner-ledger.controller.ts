import {
  Controller,
  Get,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  contentDispositionAttachment,
  PARTNER_ROLES,
  partnerLedgerListQuerySchema,
  type PartnerLedgerListQueryInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { exportRateLimit } from '../../common/throttling/rate-limit';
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
  @UseGuards(ThrottlerGuard)
  @Throttle(exportRateLimit)
  async exportCsv(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.ledgerService.exportPartnerLedgerCsv(
      req.user!,
      getRequestAuditMeta(req),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', contentDispositionAttachment(csv.filename));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return csv.csv;
  }

  @Get('export.pdf')
  @UseGuards(ThrottlerGuard)
  @Throttle(exportRateLimit)
  async exportPdf(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.ledgerService.exportPartnerLedgerPdf(
      req.user!,
      getRequestAuditMeta(req),
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', contentDispositionAttachment(exported.filename));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(exported.pdf);
  }
}
