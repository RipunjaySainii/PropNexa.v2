import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import {
  bookingListQuerySchema,
  bookingPaymentProofListQuerySchema,
  confirmPayableSchema,
  createBookingSchema,
  paymentProofSubmitSchema,
  type BookingListQueryInput,
  type BookingPaymentProofListQueryInput,
  type ConfirmPayableInput,
  type CreateBookingInput,
  type PaymentProofSubmitInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { MAX_UPLOAD_BYTES } from '../files/file-validation';
import type { UploadedFileLike } from '../files/files.service';
import { BookingsService } from './bookings.service';
import { PaymentProofsService } from './payment-proofs.service';

@Controller('builder/bookings')
@Roles('BUILDER_USER')
export class BuilderBookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly paymentProofsService: PaymentProofsService,
  ) {}

  @Post()
  createBooking(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createBookingSchema)) body: CreateBookingInput,
  ) {
    return this.bookingsService.createBooking(
      req.user!,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get()
  listBookings(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(bookingListQuerySchema)) query: BookingListQueryInput,
  ) {
    return this.bookingsService.listBuilderBookings(req.user!.userId, query);
  }

  @Post(':id/confirm-payable')
  @HttpCode(200)
  confirmPayable(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(confirmPayableSchema)) body: ConfirmPayableInput,
  ) {
    return this.bookingsService.confirmPayable(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Post(':id/payment-proofs')
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10, parts: 15 },
    }),
  )
  submitPaymentProof(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @UploadedFile() file: UploadedFileLike | undefined,
    @Body(new ZodValidationPipe(paymentProofSubmitSchema)) body: PaymentProofSubmitInput,
  ) {
    return this.paymentProofsService.submitBuilderProof(
      req.user!,
      id,
      file,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get(':id/payment-proofs')
  listPaymentProofs(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(bookingPaymentProofListQuerySchema))
    query: BookingPaymentProofListQueryInput,
  ) {
    return this.paymentProofsService.listBuilderProofs(req.user!, id, query.status);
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
