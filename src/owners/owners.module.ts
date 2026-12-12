import { forwardRef, Global, Module } from '@nestjs/common';
import { OwnersService } from './owners.service';
import { BotService } from 'src/bot/bot.service';
import { BotModule } from 'src/bot/bot.module';
import { OwnerReportService } from './owner-report.service';
import { Owner_booking_ReportService } from './owner-booking-report.service';

@Global()
@Module({
   imports: [forwardRef(() => BotModule)],
  providers: [OwnersService,OwnerReportService,Owner_booking_ReportService],
  exports: [OwnersService, OwnerReportService,Owner_booking_ReportService],
})
export class OwnersModule {}
