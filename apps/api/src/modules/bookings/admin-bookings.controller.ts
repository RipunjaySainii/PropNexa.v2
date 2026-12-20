import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  ADMIN_ROLES,
  adminBookingListQuerySchema,
  cancelBookingSchema,
  type AdminBookingListQueryInput,
  type CancelBookingInput,
} from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { BookingsService } from './bookings.service';

@Controller('admin/bookings')
@Roles(...ADMIN_ROLES)
@RequireMfa()
export class AdminBookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Get()
  listBookings(
    @Query(new ZodValidationPipe(adminBookingListQuerySchema))
    query: AdminBookingListQueryInput,
  ) {
    return this.bookingsService.listAdminBookings(query);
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
}
