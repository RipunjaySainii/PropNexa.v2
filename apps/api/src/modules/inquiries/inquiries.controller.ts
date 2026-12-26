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
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import {
  createInquirySchema,
  GRIEVANCE_CATEGORIES,
  INQUIRY_STATUSES,
  INQUIRY_TYPES,
  updateInquirySchema,
  type CreateInquiryInput,
  type GrievanceCategory,
  type InquiryStatus,
  type InquiryType,
  type UpdateInquiryInput,
} from '@propnexa/shared';
import { Public } from '../../common/decorators/public.decorator';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { inquiryRateLimit } from '../../common/throttling/rate-limit';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { InquiriesService } from './inquiries.service';

const inquiryListQuerySchema = z.strictObject({
  status: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.enum(INQUIRY_STATUSES).optional(),
  ),
  inquiryType: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.enum(INQUIRY_TYPES).optional(),
  ),
  grievanceCategory: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.enum(GRIEVANCE_CATEGORIES).optional(),
  ),
  page: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number().int().min(1).optional(),
  ),
  limit: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number().int().min(1).max(100).optional(),
  ),
});

@Controller('public/inquiries')
export class PublicInquiriesController {
  constructor(private readonly inquiriesService: InquiriesService) {}

  @Public()
  @Post()
  @HttpCode(201)
  @UseGuards(ThrottlerGuard)
  @Throttle(inquiryRateLimit)
  create(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createInquirySchema)) body: CreateInquiryInput,
  ) {
    return this.inquiriesService.createPublicInquiry(body, getRequestAuditMeta(req));
  }
}

@Controller('admin/inquiries')
@Roles('OPS_ADMIN', 'SUPER_ADMIN')
@RequireMfa()
export class AdminInquiriesController {
  constructor(private readonly inquiriesService: InquiriesService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(inquiryListQuerySchema))
    query: {
      status?: InquiryStatus;
      inquiryType?: InquiryType;
      grievanceCategory?: GrievanceCategory;
      page?: number;
      limit?: number;
    },
  ) {
    return this.inquiriesService.listInquiries(query);
  }

  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateInquirySchema)) body: UpdateInquiryInput,
  ) {
    return this.inquiriesService.updateInquiry(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }
}
