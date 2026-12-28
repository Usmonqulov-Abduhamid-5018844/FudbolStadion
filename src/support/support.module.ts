import { Module } from '@nestjs/common';
import { UtileModule } from '../utils/utils.module';
import { SupportService } from './support.service';

@Module({
  imports: [UtileModule],
  providers: [SupportService],
})
export class SupportModule {}
