import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import {
  builderProfilePatchSchema,
  mediaAttachSchema,
  projectCreateSchema,
  projectPatchSchema,
  unitCreateSchema,
  unitPatchSchema,
  type BuilderProfilePatchInput,
  type MediaAttachInput,
  type ProjectCreateInput,
  type ProjectPatchInput,
  type UnitCreateInput,
  type UnitPatchInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { BuildersService } from './builders.service';

@Controller('builder')
@Roles('BUILDER_USER')
export class BuildersController {
  constructor(private readonly buildersService: BuildersService) {}

  @Get('profile')
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.buildersService.getProfile(req.user!.userId);
  }

  @Patch('profile')
  updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(builderProfilePatchSchema)) body: BuilderProfilePatchInput,
  ) {
    return this.buildersService.updateProfile(
      req.user!.userId,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get('projects')
  listProjects(@Req() req: AuthenticatedRequest) {
    return this.buildersService.listProjects(req.user!.userId);
  }

  @Post('projects')
  @HttpCode(201)
  createProject(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(projectCreateSchema)) body: ProjectCreateInput,
  ) {
    return this.buildersService.createProject(
      req.user!.userId,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get('projects/:id/mandates')
  getProjectMandates(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.buildersService.getProjectMandates(req.user!.userId, id);
  }

  @Post('projects/:id/submit')
  @HttpCode(200)
  submitProject(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.buildersService.submitProject(
      req.user!.userId,
      id,
      getRequestAuditMeta(req),
    );
  }

  @Post('projects/:id/units')
  @HttpCode(201)
  createUnit(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(unitCreateSchema)) body: UnitCreateInput,
  ) {
    return this.buildersService.createUnit(
      req.user!.userId,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Post('projects/:id/media')
  @HttpCode(201)
  attachMedia(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(mediaAttachSchema)) body: MediaAttachInput,
  ) {
    return this.buildersService.attachMedia(
      req.user!.userId,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Patch('units/:unitId')
  updateUnit(
    @Req() req: AuthenticatedRequest,
    @Param('unitId') unitId: string,
    @Body(new ZodValidationPipe(unitPatchSchema)) body: UnitPatchInput,
  ) {
    return this.buildersService.updateUnit(
      req.user!.userId,
      unitId,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get('projects/:id')
  getProject(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.buildersService.getProject(req.user!.userId, id);
  }

  @Patch('projects/:id')
  updateProject(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(projectPatchSchema)) body: ProjectPatchInput,
  ) {
    return this.buildersService.updateProject(
      req.user!.userId,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }
}
