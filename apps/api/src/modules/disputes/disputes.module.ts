import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { AdminDisputesController } from './admin-disputes.controller';
import { DisputesService } from './disputes.service';
import { PartnerDisputesController } from './partner-disputes.controller';
import { PartnerTicketsController } from './partner-tickets.controller';
import { TicketsService } from './tickets.service';

@Module({
  imports: [FilesModule],
  controllers: [
    PartnerDisputesController,
    PartnerTicketsController,
    AdminDisputesController,
  ],
  providers: [DisputesService, TicketsService],
})
export class DisputesModule {}
