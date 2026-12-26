import { Body, Controller, Get, HttpCode, Post, Query, Req, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  ADMIN_ROLES,
  adminLedgerListQuerySchema,
  contentDispositionAttachment,
  csvExportQuerySchema,
  manualLedgerEntrySchema,
  type AdminLedgerListQueryInput,
  type CsvExportQueryInput,
  type ManualLedgerEntryInput,
} from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { exportRateLimit } from '../../common/throttling/rate-limit';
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

  @Get('export.csv')
  @UseGuards(ThrottlerGuard)
  @Throttle(exportRateLimit)
  async exportLedgerGstCsv(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(csvExportQuerySchema)) query: CsvExportQueryInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.ledgerService.exportAdminLedgerGstCsv(
      req.user!,
      query,
      getRequestAuditMeta(req),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', contentDispositionAttachment(exported.filename));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return exported.csv;
  }

  @Get('export.pdf')
  @UseGuards(ThrottlerGuard)
  @Throttle(exportRateLimit)
  async exportLedgerGstPdf(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(csvExportQuerySchema)) query: CsvExportQueryInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.ledgerService.exportAdminLedgerGstPdf(
      req.user!,
      query,
      getRequestAuditMeta(req),
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', contentDispositionAttachment(exported.filename));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(exported.pdf);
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
