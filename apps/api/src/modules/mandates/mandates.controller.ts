import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { mandateCreateSchema, type MandateCreateInput } from '@propnexa/shared';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { MandatesService } from './mandates.service';

@Controller('admin')
@Roles('OPS_ADMIN', 'SUPER_ADMIN')
@RequireMfa()
export class MandatesController {
  constructor(private readonly mandatesService: MandatesService) {}

  @Get('mandates')
  listAll() {
    return this.mandatesService.listAllMandates();
  }

  @Get('projects/:id/mandates')
  listProject(@Param('id') id: string) {
    return this.mandatesService.listProjectMandates(id);
  }

  @Post('projects/:id/mandates')
  @HttpCode(201)
  create(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(mandateCreateSchema)) body: MandateCreateInput,
  ) {
    return this.mandatesService.createMandateVersion(
      req.user!,
      id,
      body,
      getRequestAuditMeta(req),
    );
  }
}
