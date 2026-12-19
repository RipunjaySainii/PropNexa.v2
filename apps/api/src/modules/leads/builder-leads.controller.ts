import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  leadListQuerySchema,
  leadMilestoneSchema,
  rejectLeadSchema,
  type LeadListQueryInput,
  type LeadMilestoneInput,
  type RejectLeadInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { BuilderLeadsService } from './builder-leads.service';

@Controller('builder')
@Roles('BUILDER_USER')
export class BuilderLeadsController {
  constructor(private readonly builderLeadsService: BuilderLeadsService) {}

  @Get('dashboard')
  getDashboard(@Req() req: AuthenticatedRequest) {
    return this.builderLeadsService.getDashboard(req.user!.userId);
  }

  @Get('leads')
  listLeads(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(leadListQuerySchema)) query: LeadListQueryInput,
  ) {
    return this.builderLeadsService.listLeads(req.user!.userId, query);
  }

  @Get('leads/:id')
  getLead(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.builderLeadsService.getLeadById(req.user!.userId, id);
  }

  @Post('leads/:id/accept')
  @HttpCode(200)
  acceptLead(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.builderLeadsService.acceptLead(
      req.user!,
      id,
      getRequestAuditMeta(req),
    );
  }

  @Post('leads/:id/reject')
  @HttpCode(200)
  rejectLead(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(rejectLeadSchema)) body: RejectLeadInput,
  ) {
    return this.builderLeadsService.rejectLead(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Post('leads/:id/milestone')
  @HttpCode(200)
  moveMilestone(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(leadMilestoneSchema)) body: LeadMilestoneInput,
  ) {
    return this.builderLeadsService.moveMilestone(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }
}
