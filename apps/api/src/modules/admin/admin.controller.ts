import { Controller, Get, Req } from '@nestjs/common';
import { RequireMfa } from '../../common/decorators/require-mfa.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';

@Controller('admin')
@Roles('OPS_ADMIN', 'SUPER_ADMIN')
@RequireMfa()
export class AdminController {
  @Get('ping')
  ping(@Req() req: AuthenticatedRequest) {
    return {
      ok: true,
      userId: req.user!.userId,
      role: req.user!.role,
      mfaVerified: req.user!.mfaVerified,
    };
  }
}
