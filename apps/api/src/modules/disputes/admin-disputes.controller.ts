import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  ADMIN_ROLES,
  disputeListQuerySchema,
  disputeResolveSchema,
  type DisputeListQueryInput,
  type DisputeResolveInput,
} from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { DisputesService } from './disputes.service';

@Controller('admin/disputes')
@Roles(...ADMIN_ROLES)
@RequireMfa()
export class AdminDisputesController {
  constructor(private readonly disputesService: DisputesService) {}

  @Get()
  listDisputes(
    @Query(new ZodValidationPipe(disputeListQuerySchema)) query: DisputeListQueryInput,
  ) {
    return this.disputesService.listAdmin(query);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  resolveDispute(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(disputeResolveSchema)) body: DisputeResolveInput,
  ) {
    return this.disputesService.resolveAdmin(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }
}
