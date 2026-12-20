import { Module } from '@nestjs/common';
import { AdminBookingsController } from './admin-bookings.controller';
import { BookingsService } from './bookings.service';
import { BuilderBookingsController } from './builder-bookings.controller';
import { PartnerBookingsController } from './partner-bookings.controller';

@Module({
  controllers: [
    BuilderBookingsController,
    PartnerBookingsController,
    AdminBookingsController,
  ],
  providers: [BookingsService],
  exports: [BookingsService],
})
export class BookingsModule {}
