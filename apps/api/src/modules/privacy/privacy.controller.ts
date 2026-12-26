import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ADMIN_ROLES,
  adminDataRightsListQuerySchema,
  createDataRightsRequestSchema,
  dataRightsListQuerySchema,
  PARTNER_ROLES,
  updateDataRightsRequestSchema,
  withdrawConsentSchema,
  type AdminDataRightsListQueryInput,
  type CreateDataRightsRequestInput,
  type DataRightsListQueryInput,
  type UpdateDataRightsRequestInput,
  type WithdrawConsentInput,
} from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { PrivacyService } from './privacy.service';

@Controller('partner')
@Roles(...PARTNER_ROLES)
export class PartnerPrivacyController {
  constructor(private readonly privacyService: PrivacyService) {}

  @Post('leads/:id/consent/withdraw')
  @HttpCode(200)
  withdrawConsent(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(withdrawConsentSchema.default({})))
    body: WithdrawConsentInput,
  ) {
    return this.privacyService.withdrawConsent(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Post('data-rights-requests')
  @HttpCode(201)
  createDataRightsRequest(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createDataRightsRequestSchema))
    body: CreateDataRightsRequestInput,
  ) {
    return this.privacyService.createDataRightsRequest(
      req.user!,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get('data-rights-requests')
  listDataRightsRequests(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(dataRightsListQuerySchema))
    query: DataRightsListQueryInput,
  ) {
    return this.privacyService.listPartnerDataRightsRequests(req.user!.userId, query);
  }
}

@Controller('admin/data-rights-requests')
@Roles(...ADMIN_ROLES)
@RequireMfa()
export class AdminPrivacyController {
  constructor(private readonly privacyService: PrivacyService) {}

  @Get()
  listDataRightsRequests(
    @Query(new ZodValidationPipe(adminDataRightsListQuerySchema))
    query: AdminDataRightsListQueryInput,
  ) {
    return this.privacyService.listAdminDataRightsRequests(query);
  }

  @Patch(':id')
  reviewDataRightsRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateDataRightsRequestSchema))
    body: UpdateDataRightsRequestInput,
  ) {
    return this.privacyService.reviewDataRightsRequest(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }
}
