import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  bookingListQuerySchema,
  PARTNER_ROLES,
  type BookingListQueryInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { BookingsService } from './bookings.service';

@Controller('partner/bookings')
@Roles(...PARTNER_ROLES)
export class PartnerBookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Get()
  listBookings(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(bookingListQuerySchema)) query: BookingListQueryInput,
  ) {
    return this.bookingsService.listPartnerBookings(req.user!.userId, query);
  }
}
