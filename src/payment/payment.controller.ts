import {
  Controller,
  Get,
  Post,
  Body,
  Logger,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { PaymentService } from './payment.service';
import { PaylovWebhookDto } from './dto/create-paylov.dto';
import { PaylovService } from 'src/paylov/paylov.service';
import { PaylovState } from 'src/helpers/interface/enum';

@Controller('payment')
export class PaymentController {
  private readonly logger = new Logger(PaymentController.name);
  constructor(
    private readonly paymentService: PaymentService,
    private readonly paylove: PaylovService,
  ) {}

  @Get()
  findAll() {
    return this.paymentService.findAll();
  }

  // @Post('octo-webhook')
  // @HttpCode(HttpStatus.OK)
  // async creates(@Body() data: CreatOcto_PaymentDto) {
  //   const transactionId = data.shop_transaction_id;

  //   if (transactionId.startsWith('premium_')) {
  //     return await this.paymentService.octoPremium_payments(data);
  //   }

  //   if (transactionId.startsWith('booking_')) {
  //     return await this.paymentService.octoBooking_payments(data);
  //   }

  //   this.logger.warn(
  //     `octo-webhook: noma'lum transactionId format: ${transactionId}`,
  //   );
  //   return { success: false };
  // }

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  async paylov(@Body() data: PaylovWebhookDto) {
    this.logger.warn(
      `WEBHOOK DEBUG keys=${Object.keys(data).join(',')} ` +
        `msg=${data.order_id}:${data.payment_id}:${data.state}:${data.timestamp} ` +
        `sigLen=${data.signature?.length ?? 0}`,
    );

    // 1) Imzo
    if (!this.paylove.verifyWebhookSignature(data)) {
      this.logger.warn(`paylov webhook: imzo noto'g'ri (${data.external_id})`);
      throw new UnauthorizedException();
    }
    const [prefix, id] = data.external_id.split(':');

    if (prefix !== 'PR' && prefix !== 'BK') {
      this.logger.warn(
        `paylov webhook: noma'lum external_id: ${data.external_id}`,
      );
      return { success: false };
    }

    switch (data.state) {
      case PaylovState.SUCCESS:
        return prefix === 'PR'
          ? this.paymentService.paylovPremium_payments(id, data)
          : this.paymentService.paylovBooking_payments(id, data);

      case PaylovState.CANCELLED_BEFORE_PAYMENT:
        // hozirgi metod to'liq external_id kutsa, data.external_id qoldiring
        return this.paymentService.paylovFailed(data.external_id, data);

      case PaylovState.CANCELLED:
        return this.paymentService.paylovRefunded(data.external_id, data);

      default:
        return { success: true };
    }
  }
}
