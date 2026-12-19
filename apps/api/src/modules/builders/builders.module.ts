import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { BuildersController } from './builders.controller';
import { BuildersService } from './builders.service';

@Module({
  imports: [FilesModule],
  controllers: [BuildersController],
  providers: [BuildersService],
  exports: [BuildersService],
})
export class BuildersModule {}
