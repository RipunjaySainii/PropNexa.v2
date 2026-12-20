import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import {
  ADMIN_ROLES,
  auditLogListQuerySchema,
  builderReviewSchema,
  mediaReviewSchema,
  partnerReviewSchema,
  projectReviewSchema,
  VERIFICATION_STATUSES,
  PROJECT_APPROVAL_STATUSES,
  type AuditLogListQueryInput,
  type BuilderReviewInput,
  type MediaReviewInput,
  type PartnerReviewInput,
  type ProjectReviewInput,
} from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { AdminService } from './admin.service';

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.enum(values).optional(),
  );

const optionalPositiveInt = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.coerce.number().int().min(1).optional(),
);

const optionalLimit = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.coerce.number().int().min(1).max(100).optional(),
);

const partnerListQuerySchema = z.strictObject({
  status: optionalEnum(VERIFICATION_STATUSES),
  page: optionalPositiveInt,
  limit: optionalLimit,
});

const builderListQuerySchema = z.strictObject({
  status: optionalEnum(VERIFICATION_STATUSES),
  page: optionalPositiveInt,
  limit: optionalLimit,
});

const projectListQuerySchema = z.strictObject({
  status: optionalEnum(PROJECT_APPROVAL_STATUSES),
  search: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.string().trim().max(200).optional(),
  ),
  page: optionalPositiveInt,
  limit: optionalLimit,
});

type VerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'NEEDS_REUPLOAD'
  | 'EXPIRED'
  | 'SUSPENDED';
type ProjectApprovalStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'LIVE'
  | 'PAUSED'
  | 'REJECTED'
  | 'ARCHIVED';

@Controller('admin')
@Roles('OPS_ADMIN', 'SUPER_ADMIN')
@RequireMfa()
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('ping')
  ping(@Req() req: AuthenticatedRequest) {
    return {
      ok: true,
      userId: req.user!.userId,
      role: req.user!.role,
      mfaVerified: req.user!.mfaVerified,
    };
  }

  @Get('partners')
  listPartners(
    @Query(new ZodValidationPipe(partnerListQuerySchema))
    query: { status?: VerificationStatus; page?: number; limit?: number },
  ) {
    return this.adminService.listPartners(query);
  }

  @Post('partners/:id/review')
  reviewPartner(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(partnerReviewSchema)) body: PartnerReviewInput,
  ) {
    return this.adminService.reviewPartner(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get('builders')
  listBuilders(
    @Query(new ZodValidationPipe(builderListQuerySchema))
    query: { status?: VerificationStatus; page?: number; limit?: number },
  ) {
    return this.adminService.listBuilders(query);
  }

  @Post('builders/:id/review')
  reviewBuilder(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(builderReviewSchema)) body: BuilderReviewInput,
  ) {
    return this.adminService.reviewBuilder(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get('projects')
  listProjects(
    @Query(new ZodValidationPipe(projectListQuerySchema))
    query: {
      status?: ProjectApprovalStatus;
      search?: string;
      page?: number;
      limit?: number;
    },
  ) {
    return this.adminService.listProjects(query);
  }

  @Post('projects/:id/review')
  reviewProject(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(projectReviewSchema)) body: ProjectReviewInput,
  ) {
    return this.adminService.reviewProject(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Patch('projects/:projectId/media/:mediaId')
  reviewMedia(
    @Req() req: AuthenticatedRequest,
    @Param('projectId') projectId: string,
    @Param('mediaId') mediaId: string,
    @Body(new ZodValidationPipe(mediaReviewSchema)) body: MediaReviewInput,
  ) {
    return this.adminService.reviewMedia(
      req.user!,
      projectId,
      mediaId,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get('compliance/expiring')
  expiringCompliance() {
    return this.adminService.getExpiringCompliance();
  }

  @Get('dashboard')
  dashboard() {
    return this.adminService.getDashboard();
  }

  @Get('audit-logs')
  listAuditLogs(
    @Query(new ZodValidationPipe(auditLogListQuerySchema))
    query: AuditLogListQueryInput,
  ) {
    return this.adminService.listAuditLogs(query);
  }
}
