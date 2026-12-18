import { Controller, Get } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { ReferenceService } from './reference.service';

@Controller('public')
export class ReferenceController {
  constructor(private readonly referenceService: ReferenceService) {}

  @Public()
  @Get('reference')
  getReference() {
    return this.referenceService.getPublicReference();
  }
}
