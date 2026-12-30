import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Markup, session, Telegraf, TelegramError } from 'telegraf';
import { INITIAL_SESSION } from '../helpers/interface';
import { MyContext } from 'src/helpers/bot.sesion';
import { ErrorContext } from 'src/helpers/interface/enum';
import { UtilisService } from 'src/utils/utile.service';

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

@Injectable()
export class SupportService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SupportService.name);

  private bot?: Telegraf<MyContext>;

  // adminId -> javob kutayotgan userId
  private readonly pendingReplies = new Map<number, string>();

  constructor(private readonly utils: UtilisService) {}

  onModuleInit() {
    const token = process.env.SUPPORT_BOT_TOKEN;
    if (!token) {
      this.logger.warn('SUPPORT_BOT_TOKEN yo‘q, support bot ishga tushmadi');
      return;
    }

    const bot = new Telegraf<MyContext>(token);
    bot.use(
      session({ defaultSession: () => structuredClone(INITIAL_SESSION) }),
    );

    bot.start((ctx) => this.start(ctx));
    bot.action(/^sup:(\d+):(\d+)$/, (ctx) => this.replyButton(ctx));
    bot.action('supCancel', (ctx) => this.cancelReply(ctx));
    // errorFunction qo'shadigan "orqaga" tugmasi uchun
    bot.action('errorBack_1', async (ctx) => {
      await ctx.answerCbQuery().catch(() => {});
      await ctx.deleteMessage().catch(() => {});
    });
    bot.on('message', (ctx) => this.message(ctx));
    bot.catch((error) => this.logger.error(error));

    this.bot = bot;
    // await qilinmaydi: launch() bot to'xtaguncha tugamaydi
    void bot.launch().catch((error) => this.logger.error(error));
  }

  onModuleDestroy() {
    try {
      this.bot?.stop();
    } catch {
      // bot ishga tushmagan bo'lsa
    }
  }

  // .env dagi ADMIN_CHAT_ID va SUPPER_ADMIN (vergul bilan bir nechta ID ham bo'ladi)
  private getAdminIds(): string[] {
    const raw = `${process.env.ADMIN_CHAT_ID ?? ''},${process.env.SUPPER_ADMIN ?? ''}`;
    return [
      ...new Set(
        raw
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    ];
  }

  private isAdmin(id?: number): boolean {
    return id !== undefined && this.getAdminIds().includes(String(id));
  }

  async start(ctx: MyContext) {
    try {
      if (ctx.from) this.pendingReplies.delete(ctx.from.id);
      await ctx.reply(
        this.isAdmin(ctx.from?.id)
          ? '✅ Siz adminsiz. Foydalanuvchilar murojaati shu yerga keladi.'
          : '👋 Assalomu alaykum! Savol yoki muammoingizni yozib yuboring, adminlar javob beradi.',
      );
    } catch (error) {
      await this.utils.errorFunction(ctx, error, ErrorContext.USER);
    }
  }

  // Har qanday oddiy xabar: admindan bo'lsa javob, userdan bo'lsa murojaat
  async message(ctx: MyContext) {
    if (ctx.chat?.type !== 'private') return;
    const fromAdmin = this.isAdmin(ctx.from?.id);
    try {
      if (fromAdmin) await this.replyToUser(ctx);
      else await this.sendToAdmins(ctx);
    } catch (error) {
      await this.utils.errorFunction(
        ctx,
        error,
        fromAdmin ? ErrorContext.ADMIN : ErrorContext.USER,
      );
    }
  }

  // Admin "Javob yozish" tugmasini bosganda
  async replyButton(ctx: MyContext) {
    try {
      if (!this.isAdmin(ctx.from?.id)) {
        await ctx.answerCbQuery('⛔ Ruxsat yo‘q');
        return;
      }
      const [, userId] = (ctx as MyContext & { match: RegExpExecArray }).match;
      this.pendingReplies.set(ctx.from!.id, userId);

      await ctx.answerCbQuery();
      await ctx.reply(
        `✍️ #u${userId} uchun javobingizni yozing.`,
        Markup.inlineKeyboard([
          Markup.button.callback('❌ Bekor qilish', 'supCancel'),
        ]),
      );
    } catch (error) {
      await this.utils.errorFunction(ctx, error, ErrorContext.ADMIN);
    }
  }

  async cancelReply(ctx: MyContext) {
    try {
      if (ctx.from) this.pendingReplies.delete(ctx.from.id);
      await ctx.answerCbQuery('Bekor qilindi');
      await ctx.deleteMessage().catch(() => {});
    } catch (error) {
      await this.utils.errorFunction(ctx, error, ErrorContext.ADMIN);
    }
  }

  private async sendToAdmins(ctx: MyContext) {
    const from = ctx.from!;
    const message = ctx.message!;
    if ('text' in message && message.text.startsWith('/')) return;

    const name = [from.first_name, from.last_name].filter(Boolean).join(' ');
    const info = [
      '📩 <b>Yangi murojaat</b>',
      `👤 ${escapeHtml(name)}${from.username ? ` (@${from.username})` : ''}`,
      `🆔 #u${from.id}`,
    ].join('\n');

    const adminIds = this.getAdminIds();
    const results = await Promise.allSettled(
      adminIds.map(async (adminId) => {
        // forward - matn, rasm, ovoz, video hammasi boradi
        const forwarded = await ctx.telegram.forwardMessage(
          adminId,
          from.id,
          message.message_id,
        );
        await ctx.telegram.sendMessage(adminId, info, {
          parse_mode: 'HTML',
          reply_parameters: { message_id: forwarded.message_id },
          ...Markup.inlineKeyboard([
            Markup.button.callback(
              '✍️ Javob yozish',
              `sup:${from.id}:${message.message_id}`,
            ),
          ]),
        });
      }),
    );

    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        this.logger.warn(
          `Admin ${adminIds[i]} ga yuborilmadi: ${result.reason}`,
        );
      }
    });

    results.some((result) => result.status === 'fulfilled');
  }

  private async replyToUser(ctx: MyContext) {
    const message = ctx.message!;
    if ('text' in message && message.text.startsWith('/')) return;

    const adminId = ctx.from!.id;
    const userId = this.pendingReplies.get(adminId);
    if (!userId) {
      await ctx.reply(
        'Javob berish uchun murojaat ostidagi «✍️ Javob yozish» tugmasini bosing.',
      );
      return;
    }
    // yuborishdan oldin o'chiriladi: ketma-ket kelgan xabarlar ikki marta ketmaydi
    this.pendingReplies.delete(adminId);

    try {
      // oddiy xabar bo'lib boradi, userning matni qo'shilmaydi
      await ctx.telegram.copyMessage(
        userId,
        message.chat.id,
        message.message_id,
      );
    } catch (error) {
      if (error instanceof TelegramError && error.code === 403) {
        await ctx.reply(
          '⚠️ Foydalanuvchi botni bloklagan, javob yetib bormadi.',
        );
        return;
      }
      // qayta yuborish mumkin bo'lishi uchun
      this.pendingReplies.set(adminId, userId);
      throw error;
    }

    // boshqa adminlar qayta javob yozib o'tirmasligi uchun
    const adminName = ctx.from!.first_name;
    await Promise.allSettled(
      this.getAdminIds()
        .filter((id) => id !== String(adminId))
        .map((id) =>
          ctx.telegram.sendMessage(
            id,
            `ℹ️ ${adminName} #u${userId} murojaatiga javob berdi.`,
          ),
        ),
    );
  }
}
