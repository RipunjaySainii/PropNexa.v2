import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  publicProjectsQuerySchema,
  type PublicProjectsQueryInput,
} from '@propnexa/shared';
import { Public } from '../../common/decorators/public.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PublicProjectsService } from './public-projects.service';

@Controller('public/projects')
export class PublicProjectsController {
  constructor(private readonly publicProjectsService: PublicProjectsService) {}

  @Public()
  @Get()
  list(
    @Query(new ZodValidationPipe(publicProjectsQuerySchema))
    query: PublicProjectsQueryInput,
  ) {
    return this.publicProjectsService.list(query);
  }

  @Public()
  @Get(':slug')
  detail(@Param('slug') slug: string) {
    return this.publicProjectsService.getBySlug(slug);
  }

  @Public()
  @Get(':slug/media/:mediaId')
  async media(
    @Param('slug') slug: string,
    @Param('mediaId') mediaId: string,
    @Res() res: Response,
  ): Promise<void> {
    const payload = await this.publicProjectsService.getPublicMedia(slug, mediaId);
    res.setHeader('Content-Type', payload.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(payload.data);
  }

  @Public()
  @Get(':slug/rera-qr')
  async reraQr(@Param('slug') slug: string, @Res() res: Response): Promise<void> {
    const payload = await this.publicProjectsService.getPublicReraQr(slug);
    res.setHeader('Content-Type', payload.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(payload.data);
  }
}
