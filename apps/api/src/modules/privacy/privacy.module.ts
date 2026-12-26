import { Module } from '@nestjs/common';
import {
  AdminPrivacyController,
  PartnerPrivacyController,
} from './privacy.controller';
import { PrivacyService } from './privacy.service';

@Module({
  controllers: [PartnerPrivacyController, AdminPrivacyController],
  providers: [PrivacyService],
})
export class PrivacyModule {}
