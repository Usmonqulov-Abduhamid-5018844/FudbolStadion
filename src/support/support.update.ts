import { Action, Ctx, On, Start, Update } from 'nestjs-telegraf';
import { SupportService } from './support.service';
import { MyContext } from 'src/helpers/bot.sesion';


@Update()
export class SupportUpdate {
  constructor(private readonly support: SupportService) {}

  // TARTIB MUHIM: @Start va @Action lar @On('message') dan OLDIN tursin
  @Start()
  onStart(@Ctx() ctx: MyContext) {
    return this.support.start(ctx);
  }

  @Action(/^sup:(\d+):(\d+)$/)
  onReplyButton(@Ctx() ctx: MyContext) {
    return this.support.replyButton(ctx);
  }

  // errorFunction qo'shadigan "orqaga" tugmasi support botda ham ishlashi uchun
  @Action('errorBack_1')
  async onErrorBack(@Ctx() ctx: MyContext) {
    await ctx.answerCbQuery().catch(() => {});
    await ctx.deleteMessage().catch(() => {});
  }

  @On('message')
  onMessage(@Ctx() ctx: MyContext) {
    return this.support.message(ctx);
  }
}