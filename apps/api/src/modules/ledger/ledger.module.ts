import { Module } from '@nestjs/common';
import { AdminLedgerController } from './admin-ledger.controller';
import { LedgerService } from './ledger.service';
import { PartnerLedgerController } from './partner-ledger.controller';

@Module({
  controllers: [AdminLedgerController, PartnerLedgerController],
  providers: [LedgerService],
  exports: [LedgerService],
})
export class LedgerModule {}
