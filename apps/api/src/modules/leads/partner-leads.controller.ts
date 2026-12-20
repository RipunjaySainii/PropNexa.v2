import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  consentOtpRequestSchema,
  createLeadSchema,
  leadListQuerySchema,
  PARTNER_ROLES,
  type ConsentOtpRequestInput,
  type CreateLeadInput,
  type LeadListQueryInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { consentOtpRateLimit } from '../../common/throttling/rate-limit';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { PartnerLeadsService } from './partner-leads.service';

@Controller('partner/leads')
@Roles(...PARTNER_ROLES)
export class PartnerLeadsController {
  constructor(private readonly partnerLeadsService: PartnerLeadsService) {}

  @Post('consent-otp')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle(consentOtpRateLimit)
  sendConsentOtp(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(consentOtpRequestSchema)) body: ConsentOtpRequestInput,
  ) {
    return this.partnerLeadsService.sendConsentOtp(
      req.user!,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Post()
  createLead(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createLeadSchema)) body: CreateLeadInput,
  ) {
    return this.partnerLeadsService.createLead(
      req.user!,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get()
  listLeads(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(leadListQuerySchema)) query: LeadListQueryInput,
  ) {
    return this.partnerLeadsService.listLeads(req.user!.userId, query);
  }

  @Get(':id')
  getLead(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.partnerLeadsService.getLeadById(req.user!.userId, id);
  }
}
