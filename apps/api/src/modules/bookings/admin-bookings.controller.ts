import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  ADMIN_ROLES,
  adminBookingListQuerySchema,
  bookingPaymentProofListQuerySchema,
  cancelBookingSchema,
  contentDispositionAttachment,
  csvExportQuerySchema,
  rejectPaymentProofSchema,
  type AdminBookingListQueryInput,
  type BookingPaymentProofListQueryInput,
  type CancelBookingInput,
  type CsvExportQueryInput,
  type RejectPaymentProofInput,
} from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { exportRateLimit } from '../../common/throttling/rate-limit';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { BookingsService } from './bookings.service';
import { PaymentProofsService } from './payment-proofs.service';

@Controller('admin/bookings')
@Roles(...ADMIN_ROLES)
@RequireMfa()
export class AdminBookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly paymentProofsService: PaymentProofsService,
  ) {}

  @Get()
  listBookings(
    @Query(new ZodValidationPipe(adminBookingListQuerySchema))
    query: AdminBookingListQueryInput,
  ) {
    return this.bookingsService.listAdminBookings(query);
  }

  @Get('export.csv')
  @UseGuards(ThrottlerGuard)
  @Throttle(exportRateLimit)
  async exportBookingTransactionsCsv(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(csvExportQuerySchema)) query: CsvExportQueryInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.bookingsService.exportAdminBookingTransactionsCsv(
      req.user!,
      query,
      getRequestAuditMeta(req),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', contentDispositionAttachment(exported.filename));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return exported.csv;
  }

  @Post(':id/verify')
  @HttpCode(200)
  verifyBooking(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.bookingsService.verifyBooking(
      req.user!,
      id,
      getRequestAuditMeta(req),
    );
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancelBooking(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(cancelBookingSchema)) body: CancelBookingInput,
  ) {
    return this.bookingsService.cancelBooking(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get(':id/payment-proofs')
  listPaymentProofs(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(bookingPaymentProofListQuerySchema))
    query: BookingPaymentProofListQueryInput,
  ) {
    return this.paymentProofsService.listAdminProofs(id, query.status);
  }

  @Post(':id/payment-proofs/:proofId/approve')
  @HttpCode(200)
  approvePaymentProof(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('proofId') proofId: string,
  ) {
    return this.paymentProofsService.approveProof(
      req.user!,
      id,
      proofId,
      getRequestAuditMeta(req),
    );
  }

  @Post(':id/payment-proofs/:proofId/reject')
  @HttpCode(200)
  rejectPaymentProof(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('proofId') proofId: string,
    @Body(new ZodValidationPipe(rejectPaymentProofSchema)) body: RejectPaymentProofInput,
  ) {
    return this.paymentProofsService.rejectProof(
      req.user!,
      id,
      proofId,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get(':id/payment-proofs/:proofId/download')
  async downloadPaymentProof(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('proofId') proofId: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.paymentProofsService.getProofForDownload(
      req.user!,
      id,
      proofId,
    );
    const safeName = result.originalFilename.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(result.data);
  }
}
