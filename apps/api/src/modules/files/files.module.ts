import { Module } from '@nestjs/common';
import { DocumentsController, FilesController } from './files.controller';
import { FilesService } from './files.service';

@Module({
  controllers: [FilesController, DocumentsController],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesModule {}
