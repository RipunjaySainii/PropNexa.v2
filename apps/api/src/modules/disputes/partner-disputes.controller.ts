import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import {
  disputeCreateSchema,
  disputeListQuerySchema,
  PARTNER_ROLES,
  type DisputeCreateInput,
  type DisputeListQueryInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { DisputesService } from './disputes.service';

@Controller('partner/disputes')
@Roles(...PARTNER_ROLES)
export class PartnerDisputesController {
  constructor(private readonly disputesService: DisputesService) {}

  @Post()
  createDispute(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(disputeCreateSchema)) body: DisputeCreateInput,
  ) {
    return this.disputesService.createForPartner(
      req.user!,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get()
  listDisputes(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(disputeListQuerySchema)) query: DisputeListQueryInput,
  ) {
    return this.disputesService.listForPartner(req.user!.userId, query);
  }
}
