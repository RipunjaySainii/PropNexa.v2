import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import {
  PARTNER_ROLES,
  partnerKycSubmitSchema,
  partnerProfilePatchSchema,
  type PartnerKycSubmitInput,
  type PartnerProfilePatchInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { PartnersService } from './partners.service';

@Controller('partner')
@Roles(...PARTNER_ROLES)
export class PartnersController {
  constructor(private readonly partnersService: PartnersService) {}

  @Get('profile')
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.partnersService.getProfile(req.user!.userId);
  }

  @Get('dashboard')
  getDashboard(@Req() req: AuthenticatedRequest) {
    return this.partnersService.getDashboard(req.user!.userId);
  }

  @Patch('profile')
  updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(partnerProfilePatchSchema)) body: PartnerProfilePatchInput,
  ) {
    return this.partnersService.updateProfile(
      req.user!.userId,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Post('kyc/submit')
  @HttpCode(200)
  submitKyc(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(partnerKycSubmitSchema)) body: PartnerKycSubmitInput,
  ) {
    return this.partnersService.submitKyc(
      req.user!.userId,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get('projects')
  getProjects(@Req() req: AuthenticatedRequest) {
    return this.partnersService.getProjects(req.user!.userId);
  }

  @Get('projects/:id')
  getProject(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.partnersService.getProjectById(req.user!.userId, id);
  }

  @Post('projects/:id/save')
  @HttpCode(200)
  saveProject(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.partnersService.saveProject(req.user!.userId, id);
  }

  @Delete('projects/:id/save')
  unsaveProject(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.partnersService.unsaveProject(req.user!.userId, id);
  }
}
