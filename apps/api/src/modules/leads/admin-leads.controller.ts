import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  ADMIN_ROLES,
  adminLeadListQuerySchema,
  adminOverrideLeadSchema,
  type AdminLeadListQueryInput,
  type AdminOverrideLeadInput,
} from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { AdminLeadsService } from './admin-leads.service';

@Controller('admin/leads')
@Roles(...ADMIN_ROLES)
@RequireMfa()
export class AdminLeadsController {
  constructor(private readonly adminLeadsService: AdminLeadsService) {}

  @Get()
  listLeads(
    @Query(new ZodValidationPipe(adminLeadListQuerySchema))
    query: AdminLeadListQueryInput,
  ) {
    return this.adminLeadsService.listLeads(query);
  }

  @Get(':id')
  getLead(@Param('id') id: string) {
    return this.adminLeadsService.getLeadById(id);
  }

  @Post(':id/override-status')
  @HttpCode(200)
  overrideStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(adminOverrideLeadSchema)) body: AdminOverrideLeadInput,
  ) {
    return this.adminLeadsService.overrideStatus(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }
}
