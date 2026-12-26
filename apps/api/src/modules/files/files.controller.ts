import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import {
  documentRegisterSchema,
  type DocumentRegisterInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { FilesService, type UploadedFileLike } from './files.service';
import { MAX_UPLOAD_BYTES } from './file-validation';

const presignUploadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120),
  sizeBytes: z.number().int().positive(),
});

@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post('presign-upload')
  @HttpCode(200)
  presignUpload(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(presignUploadSchema))
    body: z.infer<typeof presignUploadSchema>,
  ) {
    return this.filesService.presignUpload(req.user!, body);
  }

  @Post('upload')
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5, parts: 10 },
    }),
  )
  async upload(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: UploadedFileLike | undefined,
  ) {
    if (!file) {
      throw new AppError('VALIDATION_ERROR', 'A multipart file field named "file" is required.');
    }
    return this.filesService.uploadFile(req.user!, file);
  }
}

@Controller('documents')
export class DocumentsController {
  constructor(private readonly filesService: FilesService) {}

  @Post()
  @HttpCode(201)
  register(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(documentRegisterSchema)) body: DocumentRegisterInput,
  ) {
    return this.filesService.registerDocument(req.user!, body, getRequestAuditMeta(req));
  }

  @Get(':id/download')
  async download(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.filesService.getDocumentForDownload(req.user!, id);
    const safeName = result.originalFilename.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(result.data);
  }
}
