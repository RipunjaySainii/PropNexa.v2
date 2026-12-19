import { Module } from '@nestjs/common';
import { AdminLeadsController } from './admin-leads.controller';
import { AdminLeadsService } from './admin-leads.service';
import { BuilderLeadsController } from './builder-leads.controller';
import { BuilderLeadsService } from './builder-leads.service';
import { ConsentOtpService } from './consent-otp.service';
import { LeadExpiryService } from './lead-expiry.service';
import { PartnerLeadsController } from './partner-leads.controller';
import { PartnerLeadsService } from './partner-leads.service';

@Module({
  controllers: [
    PartnerLeadsController,
    BuilderLeadsController,
    AdminLeadsController,
  ],
  providers: [
    ConsentOtpService,
    PartnerLeadsService,
    BuilderLeadsService,
    AdminLeadsService,
    LeadExpiryService,
  ],
  exports: [LeadExpiryService],
})
export class LeadsModule {}
