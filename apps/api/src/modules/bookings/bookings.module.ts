import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { AdminBookingsController } from './admin-bookings.controller';
import { BookingsService } from './bookings.service';
import { BuilderBookingsController } from './builder-bookings.controller';
import { PartnerBookingsController } from './partner-bookings.controller';
import { PaymentProofsService } from './payment-proofs.service';

@Module({
  imports: [FilesModule],
  controllers: [
    BuilderBookingsController,
    PartnerBookingsController,
    AdminBookingsController,
  ],
  providers: [BookingsService, PaymentProofsService],
  exports: [BookingsService, PaymentProofsService],
})
export class BookingsModule {}
