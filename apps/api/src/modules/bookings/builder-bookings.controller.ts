import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  bookingListQuerySchema,
  confirmPayableSchema,
  createBookingSchema,
  type BookingListQueryInput,
  type ConfirmPayableInput,
  type CreateBookingInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { BookingsService } from './bookings.service';

@Controller('builder/bookings')
@Roles('BUILDER_USER')
export class BuilderBookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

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
}
