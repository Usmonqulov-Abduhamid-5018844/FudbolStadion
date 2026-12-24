import { Injectable, Logger } from '@nestjs/common';
import {
  Admin_S,
  AdminStatus,
  NotificationType,
  PayoutStatus,
  PremiumPlan,
  PremiumReason,
  Prisma,
  TransactionStatus,
} from '@prisma/client';
import { formatDate, formatDateTime } from 'src/helpers/dateFormat';
import { escapeHtml } from 'src/helpers/stadions';
import { formatSum } from 'src/utils/utile.service';
import { I18nService } from 'nestjs-i18n';
import { MyContext } from 'src/helpers/bot.sesion';
import { PLAN_LABELS } from 'src/helpers/interface';
import {
  Admin_menu,
  Admin_owners,
  Admin_stadions,
  Booking_limit,
  ErrorContext,
  PAYOUT_ICON,
} from 'src/helpers/interface/enum';
import { getLocation } from 'src/helpers/lokationSeorch';
import { getPremiumReasonText } from 'src/helpers/reason';
import { NotifikationService } from 'src/notifikation/notifikation.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { UtilisService } from 'src/utils/utile.service';
import { InlineKeyboardButton } from 'telegraf/types';

import { Booking_status, RefundStatus } from '@prisma/client';
import { statusMap } from 'src/helpers/bookingStatus';
import { getPaymentText } from 'src/helpers/peyments_type';

const REFUND_DONE = RefundStatus.SUCCEEDED;

const BOOKING_PAGE_SIZE = 5;
const TX_PAGE_SIZE = 5;

const ADMIN_TEXT = {
  empty: 'Hech narsa topilmadi',
  notFound: 'Topilmadi',
  stateChanged: "Holat o'zgargan, ro'yxatni yangilang",
  notAllowed: "Bu o'tish ruxsat etilmagan",
  hasPayment:
    "Bronda muvaffaqiyatli to'lov bor. Bekor qilish uchun qaytarish oqimidan foydalaning",
  noAmount: "Tranzaksiyada summa yo'q, qo'lda belgilab bo'lmaydi",
  saved: 'Saqlandi',
};
const NEXT: Record<PayoutStatus, PayoutStatus[]> = {
  NONE: ['SUBMITTED'],
  SUBMITTED: ['CONTRACT_PENDING', 'REJECTED'],
  CONTRACT_PENDING: ['ACTIVE', 'REJECTED'],
  ACTIVE: ['REJECTED'],
  REJECTED: ['SUBMITTED'],
};

type BookingFilterKey = 'l' | 'p' | 'a' | 'r' | 'd' | 'x' | 'n';
const BOOKING_FILTERS: Record<
  BookingFilterKey,
  { label: string; statuses: Booking_status[] | null }
> = {
  l: { label: '📋 Hammasi', statuses: null },
  p: { label: '🟡 Kutilayotgan', statuses: ['PENDING'] },
  a: { label: '🟢 Faol', statuses: ['CONFIRMED', 'PAID'] },
  r: { label: '💸 Qaytarish', statuses: ['REFUND_PENDING', 'REFUNDED'] },
  d: { label: '✅ Yakunlangan', statuses: ['COMPLETED'] },
  x: { label: '❌ Bekor qilingan', statuses: ['CANCELED'] },
  n: { label: '🚫 Kelmagan', statuses: ['NOSHOW'] },
};

const BOOKING_EMOJI: Record<string, string> = {
  PENDING: '🟡',
  CONFIRMED: '🟢',
  PAID: '💳',
  COMPLETED: '✅',
  CANCELED: '❌',
  NOSHOW: '🚫',
  REFUND_PENDING: '⏳',
  REFUNDED: '💸',
};

/** Qo'lda ruxsat etilgan bron o'tishlari. */
const BOOKING_TRANSITIONS: Partial<Record<Booking_status, Booking_status[]>> = {
  PENDING: ['CONFIRMED', 'CANCELED'],
  CONFIRMED: ['COMPLETED', 'NOSHOW', 'CANCELED'],
  PAID: ['COMPLETED', 'NOSHOW'], // PAID ni bekor qilish: qaytarish oqimi orqali
};

const BOOKING_ACTION_LABEL: Partial<Record<Booking_status, string>> = {
  CONFIRMED: '✅ Tasdiqlash',
  COMPLETED: '🏁 Yakunlash',
  NOSHOW: '🚫 Kelmadi',
  CANCELED: '❌ Bekor qilish',
};

type TxFilterKey = 'r' | 'p' | 'f' | 's' | 'a';
const TX_FILTERS: Record<
  TxFilterKey,
  { label: string; where: Prisma.TranzaktionWhereInput }
> = {
  r: {
    label: '💸 Qaytarish kutilmoqda',
    where: { refund_status: RefundStatus.PENDING },
  },
  p: {
    label: "⏳ To'lov kutilmoqda",
    where: { status: TransactionStatus.PENDING },
  },
  f: {
    label: '⚠️ Muvaffaqiyatsiz',
    where: { status: TransactionStatus.FAILED },
  },
  s: {
    label: '✅ Muvaffaqiyatli',
    where: { status: TransactionStatus.SUCCESS },
  },
  a: { label: '📋 Hammasi', where: {} },
};

const TX_EMOJI: Record<string, string> = {
  PENDING: '⏳',
  SUCCESS: '✅',
  FAILED: '⚠️',
};

const DAY_MS = 24 * 60 * 60 * 1000;
export const NOTIFY_LANGS = ['uz', 'ru', 'en'] as const;

const PLAN_DAYS: Record<PremiumPlan, number> = {
  WEEK_1: 7,
  MONTH_1: 30,
  MONTH_3: 90,
  MONTH_6: 180,
  YEAR_1: 365,
};

const OWNER_LISTS = {
  pending: {
    status: 'PENDING',
    empty: 'admin.pending_empty_owner',
    title: 'admin.pending_list_owner',
  },
  active: {
    status: 'ACTIVE',
    empty: 'admin.active_empty',
    title: 'admin.active_list',
  },
  blocked: {
    status: 'BLOCKED',
    empty: 'admin.blocked_empty',
    title: 'admin.blocked_list',
  },
} as const;

const STADIUM_LISTS = {
  pending: {
    status: 'PENDING',
    empty: 'admin.pending_empty',
    title: 'admin.pending_list',
  },
  approved: {
    status: 'APPROVED',
    empty: 'admin.approved_empty',
    title: 'admin.approved_list',
  },
  rejected: {
    status: 'REJECTED',
    empty: 'admin.rejected_empty',
    title: 'admin.rejected_list',
  },
} as const;

const STADIUM_DETAILS_INCLUDE = {
  owner: true,
  region: true,
  region_items: true,
  stadionChedules: true,
  stadionOffDays: true,
  stadionSpecialSchedules: true,
  parent: {
    include: {
      stadionChedules: true,
      stadionOffDays: true,
      stadionSpecialSchedules: true,
    },
  },
} satisfies Prisma.StadionInclude;

type StadiumDetails = Prisma.StadionGetPayload<{
  include: typeof STADIUM_DETAILS_INCLUDE;
}>;

@Injectable()
export class AdminService {
  private readonly AdminChatid = (process.env.ADMIN_CHAT_ID ?? '')
    .split(',')
    .filter(Boolean)
    .map(Number);
  private readonly SupperAdmin = (process.env.SUPPER_ADMIN ?? '')
    .split(',')
    .filter(Boolean)
    .map(Number);

  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly i18n: I18nService,
    private readonly prisma: PrismaService,
    private readonly utils: UtilisService,
    private readonly notificationService: NotifikationService,
  ) {}

  private paginationRow(
    t: (key: string) => string,
    page: number,
    totalPages: number,
    cb: (page: number) => string,
  ): InlineKeyboardButton[][] {
    if (totalPages <= 1) return [];
    const row: InlineKeyboardButton[] = [];
    if (page > 1)
      row.push({ text: t('admin.Previous'), callback_data: cb(page - 1) });
    row.push({ text: `📄 ${page}/${totalPages}`, callback_data: 'ignore' });
    if (page < totalPages)
      row.push({ text: t('admin.Next'), callback_data: cb(page + 1) });
    return [row];
  }

  private bookingFilter(key: string) {
    const cfg = BOOKING_FILTERS[key as BookingFilterKey];
    if (!cfg) throw new Error(`Noto'g'ri bron filtri: ${key}`);
    return cfg;
  }

  private bookingStatusText(status: Booking_status, lang: string): string {
    return statusMap(status, this.i18n, lang) || status;
  }

  private txStatusText(tx: {
    status: string;
    refund_status: string | null;
  }): string {
    const base = `${TX_EMOJI[tx.status] ?? '•'} ${tx.status}`;
    return tx.refund_status ? `${base} · ↩️ ${tx.refund_status}` : base;
  }

  private async alertText(ctx: MyContext, text: string): Promise<void> {
    await ctx.answerCbQuery(text, { show_alert: true }).catch(() => undefined);
  }

  private tr(lang: string) {
    return (key: string, args?: Record<string, unknown>): string =>
      this.i18n.translate(key, { lang, args });
  }

  private planForDays(days: number): PremiumPlan {
    const plan = (Object.keys(PLAN_DAYS) as PremiumPlan[]).find(
      (p) => PLAN_DAYS[p] === days,
    );
    if (!plan) throw new Error(`Noto'g'ri premium muddati: ${days}`);
    return plan;
  }

  private resetOwnerDetailsSession(ctx: MyContext): void {
    ctx.session.admin_step = null;
    ctx.session.ownerId = null;
    ctx.session.currentPage = null;
    ctx.session.historyPage = null;
    ctx.session.confirment_messageId = null;
  }

  private async clearAdminDetailMessages(ctx: MyContext): Promise<void> {
    const ids = [
      ctx.session.admin_photoMessageId,
      ctx.session.admin_messageId,
    ].filter((id): id is number => typeof id === 'number');
    if (ids.length) await ctx.deleteMessages(ids).catch(() => undefined);
    ctx.session.admin_photoMessageId = null;
    ctx.session.admin_messageId = null;
  }

  async closeOwnerStadiumDetails(ctx: MyContext): Promise<void> {
    await this.clearAdminDetailMessages(ctx);
    if (ctx.session.confirment_messageId) {
      await ctx
        .deleteMessage(ctx.session.confirment_messageId)
        .catch(() => undefined);
    }
    this.resetOwnerDetailsSession(ctx);
  }

  private buildStadiumDetails(stadion: StadiumDetails, lang: string): string {
    const t = this.tr(lang);
    const noData = t('admin.stadium_list.no_data');
    const parent = stadion.parent;

    const schedules = stadion.stadionChedules.length
      ? stadion.stadionChedules
      : (parent?.stadionChedules ?? []);
    const offDaySchedules = stadion.stadionOffDays.length
      ? stadion.stadionOffDays
      : (parent?.stadionOffDays ?? []);
    const specialSchedules = stadion.stadionSpecialSchedules.length
      ? stadion.stadionSpecialSchedules
      : (parent?.stadionSpecialSchedules ?? []);

    const weekDays = schedules.length
      ? schedules
          .map(
            (s) =>
              `${t(`admin.week_days.${s.day_of_week}`)}: ${s.start_time} - ${s.end_time}`,
          )
          .join('\n')
      : noData;

    // dam olish va maxsus kunlar kalendar sanalar: formatDate to'g'ri
    const offDays = offDaySchedules.length
      ? offDaySchedules.map((d) => formatDate(d.date, lang)).join('\n')
      : noData;
    const specialDays = specialSchedules.length
      ? specialSchedules
          .map(
            (s) =>
              `${formatDate(s.date, lang)}, ${s.start_time} - ${s.end_time}`,
          )
          .join('\n')
      : noData;

    const stadionType = stadion.parent_id
      ? t('admin.stadium_list.types.child')
      : stadion.mini
        ? t('admin.stadium_list.types.mini')
        : t('admin.stadium_list.types.main');

    const yesNo = (value: boolean) =>
      t(value ? 'admin.stadium_list.yes' : 'admin.stadium_list.no');

    return t('admin.stadium_list.details', {
      id: stadion.id,
      name: escapeHtml(stadion.name),
      type: stadionType,
      location: getLocation(
        stadion.latitude,
        stadion.longitude,
        stadion.region.name,
        stadion.region_items.name,
      ),
      owner: escapeHtml(stadion.owner.full_name),
      phone: escapeHtml(stadion.owner.phone),
      price: formatSum(stadion.price ?? 0),
      maxCount: stadion.max_count,
      length: stadion.length,
      width: stadion.width,
      area: stadion.length * stadion.width,
      paymentType: stadion.payments_type,
      mini: yesNo(Boolean(stadion.mini)),
      stadionMini: yesNo(Boolean(stadion.stadion_mini)),
      workingStatus: t(
        stadion.working_status
          ? 'admin.stadium_list.working_status.active'
          : 'admin.stadium_list.working_status.inactive',
      ),
      status: t(
        `admin.stadium_list.statuses.${stadion.admin_status.toLowerCase()}`,
      ),
      latitude: stadion.latitude,
      longitude: stadion.longitude,
      weekDays,
      offDays,
      specialDays,
      createdAt: formatDateTime(stadion.createdAt, lang),
      updatedAt: formatDateTime(stadion.updatedAt, lang),
    });
  }

  private stadiumActionButtons(
    stadion: { id: number; admin_status: string },
    page: number,
    lang: string,
  ): InlineKeyboardButton[][] {
    const t = this.tr(lang);
    const approve: InlineKeyboardButton = {
      text: t('admin.stadium_list.buttons.approve'),
      callback_data: `stadiumChecking_approved_${stadion.id}_${page}`,
    };
    const reject: InlineKeyboardButton = {
      text: t('admin.stadium_list.buttons.reject'),
      callback_data: `stadiumChecking_rejected_${stadion.id}_${page}`,
    };

    switch (stadion.admin_status) {
      case 'PENDING':
        return [[approve, reject]];
      case 'APPROVED':
        return [[reject]];
      case 'REJECTED':
        return [[approve]];
      default:
        return [];
    }
  }

  private async showStadiumList(
    ctx: MyContext,
    key: keyof typeof STADIUM_LISTS,
    currentPage: number,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);
    const cfg = STADIUM_LISTS[key];
    const where = { admin_status: cfg.status as AdminStatus };

    const [list, total] = await Promise.all([
      this.prisma.stadion.findMany({
        where,
        orderBy: { id: 'asc' },
        skip: (currentPage - 1) * Admin_stadions,
        take: Admin_stadions,
      }),
      this.prisma.stadion.count({ where }),
    ]);

    if (!list.length) {
      await ctx.answerCbQuery(t(cfg.empty), { show_alert: true });
      return;
    }

    const totalPages = Math.ceil(total / Admin_stadions);
    const rows: InlineKeyboardButton[][] = list.map((s) => [
      {
        text: `🏟 ${s.name.length > 30 ? `${s.name.slice(0, 30)}...` : s.name}`,
        callback_data: `stadium_view_${s.id}_${currentPage}`,
      },
    ]);

    if (totalPages > 1) {
      const pagination: InlineKeyboardButton[] = [];
      if (currentPage > 1) {
        pagination.push({
          text: t('stadions.Previous'),
          callback_data: `stadium_${key}_0_${currentPage - 1}`,
        });
      }
      pagination.push({
        text: `📄 ${currentPage}/${totalPages}`,
        callback_data: 'ignore',
      });
      if (currentPage < totalPages) {
        pagination.push({
          text: t('stadions.Next'),
          callback_data: `stadium_${key}_0_${currentPage + 1}`,
        });
      }
      rows.push(pagination);
    }
    rows.push([{ text: t('schedule.back'), callback_data: 'admins_stadiums' }]);

    await this.utils.safeEditOrReply(ctx, t(cfg.title), {
      inline_keyboard: rows,
    });
  }

  private async showOwnerList(
    ctx: MyContext,
    key: keyof typeof OWNER_LISTS,
    currentPage: number,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);
    const cfg = OWNER_LISTS[key];
    const where = { status: cfg.status as Admin_S };

    const [owners, total] = await Promise.all([
      this.prisma.owners.findMany({
        where,
        select: { id: true, full_name: true },
        orderBy: { id: 'asc' },
        skip: (currentPage - 1) * Admin_owners,
        take: Admin_owners,
      }),
      this.prisma.owners.count({ where }),
    ]);

    if (!owners.length) {
      await ctx.answerCbQuery(t(cfg.empty), { show_alert: true });
      return;
    }

    const totalPages = Math.ceil(total / Admin_owners);
    const rows: InlineKeyboardButton[][] = owners.map((o) => [
      {
        text: `👤 ${o.full_name}`,
        callback_data: `AdminPanel_Owner_detels_${o.id}_${currentPage}`,
      },
    ]);

    if (totalPages > 1) {
      const pagination: InlineKeyboardButton[] = [];
      if (currentPage > 1) {
        pagination.push({
          text: t('admin.Previous'),
          callback_data: `AdminPanel_Owner_${key}_0_${currentPage - 1}`,
        });
      }
      pagination.push({
        text: `📄 ${currentPage}/${totalPages}`,
        callback_data: 'ignore',
      });
      if (currentPage < totalPages) {
        pagination.push({
          text: t('admin.Next'),
          callback_data: `AdminPanel_Owner_${key}_0_${currentPage + 1}`,
        });
      }
      rows.push(pagination);
    }
    rows.push([{ text: t('schedule.back'), callback_data: 'admins_owners' }]);

    await this.utils.safeEditOrReply(ctx, t(cfg.title), {
      inline_keyboard: rows,
    });
  }

  async admin_paneli(ctx: MyContext, lang: string): Promise<void> {
    try {
      const t = this.tr(lang);
      const owners = await this.prisma.owners.count();
      const btn = (
        key: string,
        callback_data: string,
        args?: Record<string, unknown>,
      ): InlineKeyboardButton => ({ text: t(key, args), callback_data });

      await this.utils.safeEditOrReply(ctx, t('admin.title'), {
        inline_keyboard: [
          [btn('admin.language', 'admins_lang')],
          [
            btn('admin.statistics', 'admins_stats'),
            btn('admin.stadiums', 'admins_stadiums'),
          ],
          [
            btn('admin.bookings', 'admins_bookings'),
            btn('admin.premium', 'admins_premium'),
          ],
          [
            btn('admin.owners', 'admins_owners', { count: owners }),
            btn('admin.broadcast', 'admins_broadcast'),
          ],
        ],
      });
      await this.closeOwnerStadiumDetails(ctx);
    } catch (error) {
      await this.utils.errorFunction(ctx, error, ErrorContext.ADMIN);
    }
  }

  async admins_stadiums(
    ctx: MyContext,
    type: string,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);
    const back = (callback_data = 'admin_back_1'): InlineKeyboardButton[] => [
      { text: t('schedule.back'), callback_data },
    ];

    switch (type) {
      case 'lang':
        await this.utils.safeEditOrReply(ctx, t('common.START'), {
          inline_keyboard: [
            [{ text: `🇺🇿 O'zbekcha`, callback_data: 'lang_uz' }],
            [{ text: `🇷🇺 Русский`, callback_data: 'lang_ru' }],
            [{ text: `🇬🇧 English`, callback_data: 'lang_en' }],
          ],
        });
        return;

      case 'stats':
        await ctx.reply('Statistika');
        return;
      case 'bookings': {
        await this.showBookingsMenu(ctx, lang);
        return;
      }
      case 'premium':
        await ctx.reply('Premium');
        return;
      case 'broadcast':
        await ctx.reply('Habar yuborish');
        return;

      case 'stadiums': {
        const [pending, approved, rejected] = await Promise.all(
          (['PENDING', 'APPROVED', 'REJECTED'] as const).map((s) =>
            this.prisma.stadion.count({ where: { admin_status: s } }),
          ),
        );
        await this.utils.safeEditOrReply(ctx, t('admin.stadium.title'), {
          inline_keyboard: [
            [
              {
                text: t('admin.stadium.pending', { count: pending }),
                callback_data: 'stadium_pending_0_1',
              },
            ],
            [
              {
                text: t('admin.stadium.approved', { count: approved }),
                callback_data: 'stadium_approved_0_1',
              },
            ],
            [
              {
                text: t('admin.stadium.rejected', { count: rejected }),
                callback_data: 'stadium_rejected_0_1',
              },
            ],
            back(),
          ],
        });
        return;
      }

      case 'owners': {
        const [active, blocked, pending] = await Promise.all(
          (['ACTIVE', 'BLOCKED', 'PENDING'] as const).map((s) =>
            this.prisma.owners.count({ where: { status: s } }),
          ),
        );
        await this.utils.safeEditOrReply(ctx, t('admin.owner.title'), {
          inline_keyboard: [
            [
              {
                text: t('admin.owner.pending', { count: pending }),
                callback_data: 'AdminPanel_Owner_pending_0_1',
              },
            ],
            [
              {
                text: t('admin.owner.active', { count: active }),
                callback_data: 'AdminPanel_Owner_active_0_1',
              },
            ],
            [
              {
                text: t('admin.owner.blocked', { count: blocked }),
                callback_data: 'AdminPanel_Owner_blocked_0_1',
              },
            ],
            [
              {
                text: t('admin.owner.search'),
                callback_data: 'AdminPanel_Owner_search_0_1',
              },
            ],
            back(),
          ],
        });
        return;
      }

      default:
        throw new Error(`admins_stadiums: noma'lum type: ${type}`);
    }
  }

  async stadium_status(
    ctx: MyContext,
    status: string,
    Id: number,
    page: string,
  ): Promise<void> {
    const lang = await this.utils.langs(ctx);
    const t = this.tr(lang);
    const currentPage = Math.max(1, Number(page) || 1);

    this.resetOwnerDetailsSession(ctx);

    if (
      status === 'pending' ||
      status === 'approved' ||
      status === 'rejected'
    ) {
      await this.showStadiumList(ctx, status, currentPage, lang);
      return;
    }

    if (status === 'view') {
      const stadion = await this.prisma.stadion.findUnique({
        where: { id: Id },
        include: STADIUM_DETAILS_INCLUDE,
      });
      if (!stadion) {
        await ctx.answerCbQuery(t('admin.not_found'), { show_alert: true });
        return;
      }

      await this.utils.safeEditOrReply(
        ctx,
        this.buildStadiumDetails(stadion, lang),
        {
          inline_keyboard: [
            ...this.stadiumActionButtons(stadion, currentPage, lang),
            [
              {
                text: t('schedule.back'),
                callback_data: `stadium_${stadion.admin_status.toLowerCase()}_0_${currentPage}`,
              },
            ],
          ],
        },
      );
      return;
    }

    throw new Error(`stadium_status: noma'lum status: ${status}`);
  }

  async status_Checking(
    ctx: MyContext,
    status: string,
    stadionId: number,
    page: number,
  ): Promise<void> {
    if (status !== 'approved' && status !== 'rejected') {
      throw new Error(`status_Checking: noma'lum status: ${status}`);
    }

    const lang = await this.utils.langs(ctx);
    const t = this.tr(lang);

    const stadion = await this.prisma.stadion.findUnique({
      where: { id: stadionId },
      select: { id: true },
    });
    if (!stadion) throw new Error(`Stadion topilmadi: id=${stadionId}`);

    const isApprove = status === 'approved';
    const text = t(
      isApprove
        ? 'admin.stadium_list.approve_confirm'
        : 'admin.stadium_list.reject_confirm',
    );
    const confirmBtn: InlineKeyboardButton = {
      text: t(
        isApprove
          ? 'admin.stadium_list.buttons.approve'
          : 'admin.stadium_list.buttons.reject',
      ),
      callback_data: `stadiumConfirm_${status}_${stadion.id}`,
    };

    const { admin_step, ownerId, currentPage } = ctx.session;
    const fromOwnerDetails =
      admin_step === 'owner_stadion_details' &&
      Boolean(ownerId) &&
      Boolean(currentPage);

    if (fromOwnerDetails) {
      if (ctx.session.confirment_messageId) {
        await ctx
          .deleteMessage(ctx.session.confirment_messageId)
          .catch(() => undefined);
      }
      await this.clearAdminDetailMessages(ctx);

      const sent = await ctx.reply(text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              confirmBtn,
              {
                text: t('schedule.back'),
                callback_data: `AdminOwnerStadium_detail_${stadionId}_${ownerId}_${currentPage}_${page}`,
              },
            ],
          ],
        },
      });
      ctx.session.confirment_messageId = sent.message_id;
      return;
    }

    await this.utils.safeEditOrReply(ctx, text, {
      inline_keyboard: [
        [
          confirmBtn,
          {
            text: t('schedule.back'),
            callback_data: `stadium_view_${stadion.id}_${page}`,
          },
        ],
      ],
    });
  }

  async stadiumConfirm(
    ctx: MyContext,
    status: string,
    stadionId: number,
  ): Promise<void> {
    if (status !== 'approved' && status !== 'rejected') {
      throw new Error(`stadiumConfirm: noma'lum status: ${status}`);
    }
    const t = this.tr(await this.utils.langs(ctx));
    const isApproved = status === 'approved';

    await this.prisma.stadion.update({
      where: { id: stadionId },
      data: { admin_status: isApproved ? 'APPROVED' : 'REJECTED' },
    });
    await ctx
      .answerCbQuery(
        t(
          isApproved
            ? 'admin.stadium_list.approved_success'
            : 'admin.stadium_list.rejected_success',
        ),
        { show_alert: true },
      )
      .catch(() => undefined);

    const { admin_step, ownerId, currentPage, historyPage } = ctx.session;
    if (
      admin_step === 'owner_stadion_details' &&
      ownerId &&
      currentPage &&
      historyPage
    ) {
      if (ctx.session.confirment_messageId) {
        await ctx
          .deleteMessage(ctx.session.confirment_messageId)
          .catch(() => undefined);
        ctx.session.confirment_messageId = null;
      }
      await this.admin_stadions_details(
        ctx,
        stadionId,
        ownerId,
        currentPage,
        historyPage,
      );
      return;
    }

    await this.stadium_status(ctx, status, stadionId, '1');
  }

  async admin_stadions_details(
    ctx: MyContext,
    stadionId: number,
    ownerId: number,
    currentPage: string,
    historyPage: string,
  ): Promise<void> {
    const lang = await this.utils.langs(ctx);
    const t = this.tr(lang);

    const stadion = await this.prisma.stadion.findFirst({
      where: { id: stadionId, owner_id: ownerId },
      include: STADIUM_DETAILS_INCLUDE,
    });
    if (!stadion) {
      await ctx.answerCbQuery(t('admin.not_found'), { show_alert: true });
      return;
    }

    const text = this.buildStadiumDetails(stadion, lang);
    const reply_markup = {
      inline_keyboard: [
        ...this.stadiumActionButtons(stadion, Number(historyPage) || 1, lang),
        [{ text: t('schedule.back'), callback_data: 'admin_back_2' }],
      ],
    };
    if (ctx.session.confirment_messageId) {
      await ctx
        .deleteMessage(ctx.session.confirment_messageId)
        .catch(() => undefined);
      ctx.session.confirment_messageId = null;
    }
    await this.clearAdminDetailMessages(ctx);

    let sent: { message_id: number } | null = null;
    if (stadion.image && text.length <= 1024) {
      sent = await ctx
        .replyWithPhoto(stadion.image, {
          caption: text,
          parse_mode: 'HTML',
          reply_markup,
        })
        .catch(() => null);
    }
    if (!sent) {
      if (stadion.image) {
        const photo = await ctx.replyWithPhoto(stadion.image).catch(() => null);
        ctx.session.admin_photoMessageId = photo?.message_id ?? null;
      }
      sent = await ctx.reply(text, { parse_mode: 'HTML', reply_markup });
    }

    ctx.session.admin_messageId = sent.message_id;
    ctx.session.admin_step = 'owner_stadion_details';
    ctx.session.ownerId = ownerId;
    ctx.session.currentPage = currentPage;
    ctx.session.historyPage = historyPage;
  }

  async AdminPanel_owner(
    ctx: MyContext,
    status: string,
    ownerId: number,
    page: number,
    action?: 'activate' | 'block',
  ): Promise<void> {
    try {
      const lang = await this.utils.langs(ctx);
      const t = this.tr(lang);
      const currentPage = Math.max(1, Number(page) || 1);

      const loadOwner = async () => {
        const owner = await this.prisma.owners.findUnique({
          where: { id: ownerId },
          select: { id: true, status: true, full_name: true },
        });
        if (!owner) throw new Error(`Owner topilmadi: id=${ownerId}`);
        return owner;
      };

      switch (status) {
        case 'pending':
        case 'active':
        case 'blocked':
          await this.showOwnerList(ctx, status, currentPage, lang);
          return;

        case 'search': {
          const sent = await ctx.reply(t('admin.search_prompt'));
          ctx.session.adminOwnerSearch = {
            active: true,
            promptMessageId: sent.message_id,
          };
          return;
        }

        case 'detels': {
          const [owner, bookingCount] = await Promise.all([
            this.prisma.owners.findUnique({
              where: { id: ownerId },
              include: {
                subscriptions: {
                  where: { isActive: true },
                  select: { id: true },
                },
                _count: { select: { stadions: true } },
              },
            }),
            this.prisma.booking.count({
              where: { stadion: { owner_id: ownerId } },
            }),
          ]);
          if (!owner) throw new Error(`Owner topilmadi: id=${ownerId}`);

          const hasActivePremium = owner.subscriptions.length > 0;
          const text = t('admin.details', {
            id: owner.id,
            fullName: escapeHtml(owner.full_name),
            phone: escapeHtml(owner.phone),
            email: escapeHtml(owner.email ?? t('admin.email_empty')),
            stadiumCount: owner._count.stadions,
            bookingCount,
            premium: t(
              hasActivePremium
                ? 'admin.Premium.active'
                : 'admin.Premium.inactive',
            ),
            status: t(`admin.status.${owner.status.toLowerCase()}`),
          });

          const statusBtn = (
            act: 'activate' | 'block',
          ): InlineKeyboardButton => ({
            text: t(
              act === 'block'
                ? 'admin.buttons.block'
                : 'admin.buttons.activate',
            ),
            callback_data: `AdminPanel_Owner_status_${act}_${owner.id}_${currentPage}`,
          });
          const statusButtons: InlineKeyboardButton[][] =
            owner.status === 'PENDING'
              ? [[statusBtn('activate'), statusBtn('block')]]
              : owner.status === 'ACTIVE'
                ? [[statusBtn('block')]]
                : [[statusBtn('activate')]];

          const canDelete =
            owner.status === 'BLOCKED' || owner.status === 'PENDING';

          await this.utils.safeEditOrReply(ctx, text, {
            inline_keyboard: [
              [
                {
                  text: t('admin.buttons.stadiums'),
                  callback_data: `AdminOwner_stadiums_${owner.id}_${currentPage}_1`,
                },
              ],
              [
                {
                  text: t('admin.buttons.premium'),
                  callback_data: `AdminOwner_premium_${owner.id}_${currentPage}_1`,
                },
              ],
              [
                {
                  text: "💳 Online to'lov",
                  callback_data: `adm_po_${owner.id}`,
                },
              ],
              ...statusButtons,
              ...(canDelete
                ? [
                    [
                      {
                        text: t('admin.buttons.delete'),
                        callback_data: `AdminPanel_Owner_delete_${owner.id}_${currentPage}`,
                      },
                    ],
                  ]
                : []),
              [
                {
                  text: t('schedule.back'),
                  callback_data: `AdminPanel_Owner_${owner.status.toLowerCase()}_${owner.id}_${currentPage}`,
                },
              ],
            ],
          });
          return;
        }

        case 'status': {
          if (!action)
            throw new Error(`AdminPanel_owner: status uchun action yo'q`);
          const owner = await loadOwner();
          const isBlock = action === 'block';

          await this.utils.safeEditOrReply(
            ctx,
            t(isBlock ? 'admin.confirm.block' : 'admin.confirm.activate', {
              fullName: escapeHtml(owner.full_name),
            }),
            {
              inline_keyboard: [
                [
                  {
                    text: t(
                      isBlock
                        ? 'admin.confirm.buttons.confirm_block'
                        : 'admin.confirm.buttons.confirm_activate',
                    ),
                    callback_data: `AdminPanel_Owner_confirm_${action}_${owner.id}_${currentPage}`,
                  },
                ],
                [
                  {
                    text: t('schedule.back'),
                    callback_data: `AdminPanel_Owner_detels_${owner.id}_${currentPage}`,
                  },
                ],
              ],
            },
          );
          return;
        }

        case 'confirm': {
          if (!action)
            throw new Error(`AdminPanel_owner: confirm uchun action yo'q`);
          const owner = await loadOwner();

          const updated = await this.prisma.owners.update({
            where: { id: owner.id },
            data: { status: action === 'block' ? 'BLOCKED' : 'ACTIVE' },
          });

          await ctx
            .answerCbQuery(
              t(
                updated.status === 'ACTIVE'
                  ? 'admin.status_updated.active'
                  : 'admin.status_updated.blocked',
                { fullName: owner.full_name },
              ),
            )
            .catch(() => undefined);
          await this.AdminPanel_owner(ctx, 'detels', updated.id, currentPage);
          return;
        }

        case 'delete': {
          const owner = await loadOwner();
          if (owner.status === 'ACTIVE') {
            throw new Error(
              `Faol egani o'chirishga urinish: owner=${owner.id}`,
            );
          }

          await this.utils.safeEditOrReply(
            ctx,
            t('admin.delete_confirm.message', {
              fullName: escapeHtml(owner.full_name),
            }),
            {
              inline_keyboard: [
                [
                  {
                    text: t('admin.delete_confirm.confirm'),
                    callback_data: `AdminPanel_Owner_deletConfirm_${owner.id}_${currentPage}`,
                  },
                ],
                [
                  {
                    text: t('schedule.back'),
                    callback_data: `AdminPanel_Owner_detels_${owner.id}_${currentPage}`,
                  },
                ],
              ],
            },
          );
          return;
        }

        case 'deletConfirm': {
          const owner = await loadOwner();
          if (owner.status === 'ACTIVE') {
            throw new Error(
              `Faol egani o'chirishga urinish: owner=${owner.id}`,
            );
          }
          const txCount = await this.prisma.tranzaktion.count({
            where: { booking: { stadion: { owner_id: owner.id } } },
          });
          if (txCount > 0) {
            await ctx.answerCbQuery(
              "Bu egada to'lov tranzaksiyalari bor, o'chirib bo'lmaydi",
              { show_alert: true },
            );
            return;
          }

          await this.prisma.owners.delete({ where: { id: owner.id } });

          await ctx
            .answerCbQuery(
              t('admin.status_updated.deleted', { fullName: owner.full_name }),
            )
            .catch(() => undefined);

          const blockedCount = await this.prisma.owners.count({
            where: { status: 'BLOCKED' },
          });
          if (blockedCount > 0) {
            await this.showOwnerList(ctx, 'blocked', 1, lang);
          } else {
            await this.admins_stadiums(ctx, 'owners', lang);
          }
          return;
        }

        default:
          throw new Error(`AdminPanel_owner: noma'lum status: ${status}`);
      }
    } catch (error) {
      this.utils.errorFunction(ctx, error, ErrorContext.ADMIN);
    }
  }

  async handleAdminOwnerSearchText(
    ctx: MyContext,
    rawQuery: string,
  ): Promise<void> {
    try {
      const lang = await this.utils.langs(ctx);
      const t = this.tr(lang);

      const query = rawQuery.trim().slice(0, 100);
      if (!query) {
        await ctx.reply(t('admin.owner.search_empty_query'));
        return;
      }

      const idAsNumber = Number(query);
      const isNumericQuery =
        Number.isInteger(idAsNumber) &&
        idAsNumber > 0 &&
        idAsNumber <= 2_147_483_647;

      // juda qisqa raqam (1-3 xona) har bir telefonga mos kelmasin
      const digitsOnly = query.replace(/\D/g, '');
      const phoneCandidates = new Set<string>();
      if (digitsOnly.length >= 4) {
        phoneCandidates.add(digitsOnly);
        if (digitsOnly.length === 9) {
          phoneCandidates.add(`998${digitsOnly}`);
        } else if (digitsOnly.length === 12 && digitsOnly.startsWith('998')) {
          phoneCandidates.add(digitsOnly.slice(3));
        }
      }

      const owners = await this.prisma.owners.findMany({
        where: {
          OR: [
            { full_name: { contains: query, mode: 'insensitive' } },
            { username: { contains: query, mode: 'insensitive' } },
            ...Array.from(phoneCandidates).map((phone) => ({
              phone: { contains: phone },
            })),
            ...(isNumericQuery ? [{ id: idAsNumber }] : []),
          ],
        },
        select: { id: true, full_name: true, status: true },
        take: 10,
        orderBy: { id: 'asc' },
      });

      if (!owners.length) {
        await ctx.reply(t('admin.search_not_found', { query }));
        return;
      }

      const statusEmoji: Record<string, string> = {
        ACTIVE: '🟢',
        PENDING: '🟡',
        BLOCKED: '🔴',
      };
      const buttons: InlineKeyboardButton[][] = owners.map((item) => [
        {
          text: `${statusEmoji[item.status] ?? '👤'} ${item.full_name}`,
          callback_data: `AdminPanel_Owner_detels_${item.id}_1`,
        },
      ]);
      buttons.push([
        { text: t('schedule.back'), callback_data: 'admins_owners' },
      ]);

      await ctx.reply(t('admin.search_results', { count: owners.length }), {
        reply_markup: { inline_keyboard: buttons },
      });
    } catch (error) {
      await this.utils.errorFunction(ctx, error, ErrorContext.ADMIN);
    }
  }

  async AdminOwner_select(
    ctx: MyContext,
    status: string,
    ownerId: number,
    currentPage: number,
    historyPage: number,
  ): Promise<void> {
    const lang = await this.utils.langs(ctx);
    const t = this.tr(lang);
    const histPage = Math.max(1, historyPage || 1);
    const back = (callback_data: string): InlineKeyboardButton[] => [
      { text: t('schedule.back'), callback_data },
    ];

    switch (status) {
      case 'premium': {
        const owner = await this.prisma.owners.findUnique({
          where: { id: ownerId },
          include: { subscriptions: { where: { isActive: true }, take: 1 } },
        });
        if (!owner) throw new Error(`Owner topilmadi: id=${ownerId}`);

        const premium = owner.subscriptions[0];
        const statistics = premium
          ? await this.prisma.premiumTransaction.groupBy({
              by: ['reason'],
              where: {
                owner_id: owner.id,
                subscription_id: premium.id,
                status: 'SUCCESS',
              },
              _sum: { duration: true },
            })
          : [];

        const statKeys: Array<[string, PremiumReason]> = [
          ['purchase', PremiumReason.PURCHASE],
          ['gift', PremiumReason.GIFT],
          ['compensation', PremiumReason.COMPENSATION],
          ['trial', PremiumReason.TRIAL],
        ];
        const statisticsText = statKeys.flatMap(([key, reason]) => {
          const days =
            statistics.find((i) => i.reason === reason)?._sum.duration ?? 0;
          return days > 0
            ? [t(`admin.premiums.statistics.${key}`, { days })]
            : [];
        });

        const text = premium
          ? t('admin.premiums.details_active', {
              owner: escapeHtml(owner.full_name),
              plan: PLAN_LABELS[lang][premium.plan],
              startDate: formatDateTime(premium.startDate, lang),
              endDate: formatDateTime(premium.endDate, lang),
              statistics: statisticsText.join('\n\n'),
            })
          : t('admin.premiums.details_inactive', {
              owner: escapeHtml(owner.full_name),
            });

        await this.utils.safeEditOrReply(ctx, text, {
          inline_keyboard: [
            [
              {
                text: t('admin.premiums.buttons.gift'),
                callback_data: `AdminOwner_gift_${owner.id}_${currentPage}_1`,
              },
            ],
            [
              {
                text: t('admin.premiums.buttons.history'),
                callback_data: `AdminOwner_history_${owner.id}_${currentPage}_1`,
              },
            ],
            back(`AdminPanel_Owner_detels_${owner.id}_${currentPage}`),
          ],
        });
        return;
      }

      case 'history': {
        const where = { ownerId, isActive: false };
        const [history, total] = await Promise.all([
          this.prisma.subscription.findMany({
            where,
            include: {
              premiumTransactions: {
                where: { status: TransactionStatus.SUCCESS },
                take: 1,
                orderBy: { createdAt: 'desc' },
              },
            },
            orderBy: { endDate: 'desc' },
            skip: (histPage - 1) * Admin_menu,
            take: Admin_menu,
          }),
          this.prisma.subscription.count({ where }),
        ]);

        if (!history.length) {
          await ctx.answerCbQuery(t('admin.premium_history.history.empty'), {
            show_alert: true,
          });
          return;
        }

        const totalPages = Math.ceil(total / Admin_menu);
        const historyText = history
          .map((item, index) => {
            const transaction = item.premiumTransactions[0];
            const isAdminGift = item.reason !== PremiumReason.PURCHASE;

            const providerLabel = isAdminGift
              ? t('admin.premium_history.provider.admin')
              : transaction?.provider
                ? `${transaction.provider}`
                : t('admin.premium_history.provider.unknown');

            return t('admin.premium_history.history.item', {
              index: (histPage - 1) * Admin_menu + index + 1,
              plan: PLAN_LABELS[lang][item.plan],
              reason: getPremiumReasonText(item.reason, this.i18n, lang),
              startDate: formatDateTime(item.startDate, lang),
              endDate: formatDateTime(item.endDate, lang),
              amount: transaction
                ? `${formatSum(transaction.amount)} ${t('admin.premium_history.currency')}`
                : t('admin.premium_history.free'),
              provider: providerLabel,
            });
          })
          .join('\n\n━━━━━━━━━━━━━━━\n\n');

        const pagination: InlineKeyboardButton[] = [];
        if (histPage > 1) {
          pagination.push({
            text: t('admin.Previous'),
            callback_data: `AdminOwner_history_${ownerId}_${currentPage}_${histPage - 1}`,
          });
        }
        pagination.push({
          text: `${histPage}/${totalPages}`,
          callback_data: 'ignore',
        });
        if (histPage < totalPages) {
          pagination.push({
            text: t('admin.Next'),
            callback_data: `AdminOwner_history_${ownerId}_${currentPage}_${histPage + 1}`,
          });
        }

        await this.utils.safeEditOrReply(
          ctx,
          t('admin.premium_history.history.title', { history: historyText }),
          {
            inline_keyboard: [
              ...(totalPages > 1 ? [pagination] : []),
              back(`AdminOwner_premium_${ownerId}_${currentPage}_1`),
            ],
          },
        );
        return;
      }

      case 'gift': {
        const reasons: PremiumReason[] = [
          PremiumReason.GIFT,
          PremiumReason.COMPENSATION,
          PremiumReason.TRIAL,
        ];
        const rows: InlineKeyboardButton[][] = reasons.map((reason) => [
          {
            text: getPremiumReasonText(reason, this.i18n, lang),
            callback_data: `ownerPremiumReason_${reason}_${ownerId}_${currentPage}`,
          },
        ]);
        rows.push(
          back(`AdminOwner_premium_${ownerId}_${currentPage}_${histPage}`),
        );

        await this.utils.safeEditOrReply(ctx, t('admin.gift.title'), {
          inline_keyboard: rows,
        });
        return;
      }

      case 'stadiums': {
        const where = { owner_id: ownerId };
        const [stadions, total] = await Promise.all([
          this.prisma.stadion.findMany({
            where,
            select: { id: true, name: true },
            orderBy: { id: 'asc' },
            skip: (histPage - 1) * Admin_menu,
            take: Admin_menu,
          }),
          this.prisma.stadion.count({ where }),
        ]);

        if (!stadions.length) {
          await ctx.answerCbQuery(t('admin.owner_stadiums.empty'), {
            show_alert: true,
          });
          return;
        }

        const totalPages = Math.ceil(total / Admin_menu);
        const rows: InlineKeyboardButton[][] = stadions.map((s) => [
          {
            text: `🏟 ${s.name.length > 25 ? `${s.name.slice(0, 25)}...` : s.name}`,
            callback_data: `AdminOwnerStadium_detail_${s.id}_${ownerId}_${currentPage}_${histPage}`,
          },
        ]);

        if (totalPages > 1) {
          const pagination: InlineKeyboardButton[] = [];
          if (histPage > 1) {
            pagination.push({
              text: t('admin.Previous'),
              callback_data: `AdminOwner_stadiums_${ownerId}_${currentPage}_${histPage - 1}`,
            });
          }
          pagination.push({
            text: `${histPage}/${totalPages}`,
            callback_data: 'ignore',
          });
          if (histPage < totalPages) {
            pagination.push({
              text: t('admin.Next'),
              callback_data: `AdminOwner_stadiums_${ownerId}_${currentPage}_${histPage + 1}`,
            });
          }
          rows.push(pagination);
        }
        rows.push(back(`AdminPanel_Owner_detels_${ownerId}_${currentPage}`));

        await this.utils.safeEditOrReply(ctx, t('admin.owner_stadiums.title'), {
          inline_keyboard: rows,
        });
        return;
      }

      default:
        throw new Error(`AdminOwner_select: noma'lum status: ${status}`);
    }
  }

  async ownerPremiumReason(
    ctx: MyContext,
    reason: string,
    ownerId: number,
    currentPage: number,
  ): Promise<void> {
    const lang = await this.utils.langs(ctx);
    const t = this.tr(lang);
    const option = (key: string, days: number): InlineKeyboardButton => ({
      text: t(`admin.gift.duration.${key}`),
      callback_data: `ownerPremiumGift_${days}_${ownerId}_${currentPage}_${reason}`,
    });

    await this.utils.safeEditOrReply(ctx, t('admin.gift.duration.title'), {
      inline_keyboard: [
        [option('week_1', 7), option('month_1', 30)],
        [option('month_3', 90), option('month_6', 180)],
        [option('year_1', 365)],
        [
          {
            text: t('schedule.back'),
            callback_data: `AdminOwner_gift_${ownerId}_${currentPage}_1`,
          },
        ],
      ],
    });
  }

  async ownerPremiumGift(
    ctx: MyContext,
    days: number,
    ownerId: number,
    currentPage: number,
    reason: PremiumReason,
  ): Promise<void> {
    const lang = await this.utils.langs(ctx);
    const t = this.tr(lang);
    const plan = this.planForDays(days);

    const owner = await this.prisma.owners.findUnique({
      where: { id: ownerId },
      select: { id: true, full_name: true },
    });
    if (!owner) throw new Error(`Owner topilmadi: id=${ownerId}`);

    const premium = await this.prisma.subscription.findFirst({
      where: { ownerId, isActive: true },
      select: { id: true },
    });

    await this.utils.safeEditOrReply(
      ctx,
      t('admin.confirm_gift.text', {
        owner: escapeHtml(owner.full_name),
        plan: PLAN_LABELS[lang][plan],
        premiumInfo: t(
          premium
            ? 'admin.confirm_gift.has_premium'
            : 'admin.confirm_gift.no_premium',
        ),
      }),
      {
        inline_keyboard: [
          [
            {
              text: t('admin.confirm_gift.confirm'),
              callback_data: `AdminOwnerConfirmGift_${days}_${owner.id}_${currentPage}_${reason}`,
            },
          ],
          [
            {
              text: t('admin.confirm_gift.cancel'),
              callback_data: `AdminOwner_premium_${owner.id}_${currentPage}_1`,
            },
          ],
        ],
      },
    );
  }

  async AdminOwnerConfirmGift(
    ctx: MyContext,
    days: number,
    ownerId: number,
    currentPage: number,
    reason: PremiumReason,
  ): Promise<void> {
    const lang = await this.utils.langs(ctx);
    const t = this.tr(lang);
    const plan = this.planForDays(days);

    const owner = await this.prisma.owners.findUnique({
      where: { id: ownerId },
      select: { id: true, full_name: true, chatID: true },
    });
    if (!owner) throw new Error(`Owner topilmadi: id=${ownerId}`);

    await this.prisma.$transaction(async (tx) => {
      const active = await tx.subscription.findFirst({
        where: { ownerId, isActive: true },
      });

      let subscriptionId: number;
      if (active) {
        // muddati o'tib ketgan (lekin hali o'chirilmagan) obunaga ham sovg'a ta'sir qilsin
        const now = new Date();
        const base = active.endDate > now ? active.endDate : now;
        await tx.subscription.update({
          where: { id: active.id },
          data: { endDate: new Date(base.getTime() + days * DAY_MS) },
        });
        subscriptionId = active.id;
      } else {
        const startDate = new Date();
        const created = await tx.subscription.create({
          data: {
            ownerId,
            plan,
            startDate,
            endDate: new Date(startDate.getTime() + days * DAY_MS),
            isActive: true,
            reason,
          },
        });
        subscriptionId = created.id;
      }

      await tx.premiumTransaction.create({
        data: {
          owner_id: ownerId,
          subscription_id: subscriptionId,
          plan,
          duration: days,
          amount: 0,
          reason,
          status: TransactionStatus.SUCCESS,
        },
      });
    });

    await ctx
      .answerCbQuery(
        t('admin.gift_success', {
          owner: owner.full_name,
          plan: PLAN_LABELS[lang][plan],
        }),
        { show_alert: true },
      )
      .catch(() => undefined);

    await this.notifyOwnerAboutGift(owner, plan);
    await this.AdminOwner_select(ctx, 'premium', owner.id, currentPage, 1);
  }

  private async notifyOwnerAboutGift(
    owner: { id: number; chatID: string },
    plan: PremiumPlan,
  ): Promise<void> {
    try {
      const translations = Object.fromEntries(
        NOTIFY_LANGS.map((l) => [
          l,
          {
            title: this.i18n.translate(
              'admin.notification.premium_gift.title',
              {
                lang: l,
              },
            ),
            message: this.i18n.translate(
              'admin.notification.premium_gift.message',
              {
                lang: l,
                args: { plan: PLAN_LABELS[l][plan] },
              },
            ),
          },
        ]),
      );

      const notification = await this.prisma.notification.create({
        data: {
          ownerId: owner.id,
          type: NotificationType.PREMIUM_EXPIRY,
          translations,
        },
      });
      await this.notificationService.sendNotification(
        owner.chatID,
        notification.id,
      );
    } catch (error) {
      this.logger.error(
        `Premium bildirishnomasi yuborilmadi: owner=${owner.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async showBookingsMenu(ctx: MyContext, lang: string): Promise<void> {
    const t = this.tr(lang);
    const [grouped, refundPending] = await Promise.all([
      this.prisma.booking.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.tranzaktion.count({
        where: { refund_status: RefundStatus.PENDING },
      }),
    ]);
    const countOf = (statuses: Booking_status[] | null) =>
      grouped
        .filter((g) => !statuses || statuses.includes(g.status))
        .reduce((sum, g) => sum + g._count._all, 0);

    const rows = (
      Object.entries(BOOKING_FILTERS) as [
        BookingFilterKey,
        (typeof BOOKING_FILTERS)[BookingFilterKey],
      ][]
    ).map(([key, cfg]) => [
      {
        text: `${cfg.label} (${countOf(cfg.statuses)})`,
        callback_data: `adminBk_list_${key}_1`,
      },
    ]);

    await this.utils.safeEditOrReply(
      ctx,
      '📅 <b>Bronlar va tranzaksiyalar</b>',
      {
        inline_keyboard: [
          ...rows,
          [
            {
              text: `💸 Qaytarish kutilmoqda (${refundPending})`,
              callback_data: 'adminTx_list_r_1',
            },
          ],
          [{ text: '💳 Tranzaksiyalar', callback_data: 'adminTx_menu' }],
          [{ text: t('schedule.back'), callback_data: 'admin_back_1' }],
        ],
      },
    );
  }

  async adminBookingList(
    ctx: MyContext,
    filterKey: string,
    page: number,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);
    const cfg = this.bookingFilter(filterKey);
    const where: Prisma.BookingWhereInput = cfg.statuses
      ? { status: { in: cfg.statuses } }
      : {};

    const total = await this.prisma.booking.count({ where });
    if (!total) {
      await this.alertText(ctx, ADMIN_TEXT.empty);
      return;
    }
    const totalPages = Math.ceil(total / BOOKING_PAGE_SIZE);
    const currentPage = Math.min(Math.max(1, page), totalPages);

    const items = await this.prisma.booking.findMany({
      where,
      orderBy: [{ startAt: 'desc' }, { id: 'desc' }],
      skip: (currentPage - 1) * BOOKING_PAGE_SIZE,
      take: BOOKING_PAGE_SIZE,
      select: {
        id: true,
        status: true,
        date: true,
        start_time: true,
        total_price: true,
      },
    });

    const rows: InlineKeyboardButton[][] = items.map((b) => [
      {
        text: `${BOOKING_EMOJI[b.status] ?? '•'} #${b.id} · ${this.utils.formatCalendarDate(b.date).slice(0, 5)} ${b.start_time} · ${formatSum(b.total_price)}`,
        callback_data: `adminBk_v_${b.id}_${filterKey}_${currentPage}`,
      },
    ]);

    await this.utils.safeEditOrReply(ctx, `${cfg.label} · ${total} ta`, {
      inline_keyboard: [
        ...rows,
        ...this.paginationRow(
          t,
          currentPage,
          totalPages,
          (p) => `adminBk_list_${filterKey}_${p}`,
        ),
        [{ text: t('schedule.back'), callback_data: 'admins_bookings' }],
      ],
    });
  }

  async adminBookingView(
    ctx: MyContext,
    bookingId: number,
    filterKey: string,
    page: number,
    canEdit: boolean,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);
    const b = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        stadion: {
          select: { name: true, owner: { select: { full_name: true } } },
        },
        user: { select: { full_name: true, phone: true, username: true } },
        tranzaktions: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, status: true, amount: true, refund_status: true },
        },
      },
    });
    if (!b) {
      await this.alertText(ctx, ADMIN_TEXT.notFound);
      return;
    }

    const customer = b.user
      ? [
          escapeHtml(b.user.full_name),
          escapeHtml(b.user.phone),
          b.user.username ? `@${escapeHtml(b.user.username)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : `${escapeHtml(b.customer_name ?? '—')} · ${escapeHtml(b.customer_phone ?? '—')}`;

    const txLines = b.tranzaktions.length
      ? b.tranzaktions
          .map(
            (tx) =>
              `• <code>${tx.id.slice(0, 8)}</code> ${this.txStatusText(tx)} · ${formatSum(tx.amount ?? 0)}`,
          )
          .join('\n')
      : '—';

    const text = [
      `📅 <b>Bron #${b.id}</b>`,
      `🏟 ${escapeHtml(b.stadion.name)} (${escapeHtml(b.stadion.owner.full_name)})`,
      `🗓 ${this.utils.formatCalendarDate(b.date)} · ⏰ ${b.start_time}–${b.end_time}`,
      `👤 ${customer}`,
      `💰 ${formatSum(b.total_price)} so'm · ${getPaymentText(b.payment_method, this.i18n.translate('peyments', { lang }))}`,
      `📌 Holat: <b>${this.bookingStatusText(b.status, lang)}</b>${b.check_in ? ' · ✔️ kelgan' : ''}`,
      `🕒 Yaratilgan: ${formatDateTime(b.createdAt, lang)}`,
      b.expires_at && b.status === 'PENDING'
        ? `⌛ Muddati: ${formatDateTime(b.expires_at, lang)}`
        : null,
      '',
      '<b>💳 Tranzaksiyalar</b>',
      txLines,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    const actionRows: InlineKeyboardButton[][] = (
      canEdit ? (BOOKING_TRANSITIONS[b.status] ?? []) : []
    ).map((target) => [
      {
        text: BOOKING_ACTION_LABEL[target] ?? target,
        callback_data: `adminBk_ask_${b.id}_${target}_${filterKey}_${page}`,
      },
    ]);
    const txRows: InlineKeyboardButton[][] = b.tranzaktions.map((tx) => [
      {
        text: `💳 ${tx.id.slice(0, 8)} · ${tx.status}`,
        callback_data: `adminTx_v_${tx.id}_b_${b.id}`,
      },
    ]);

    await this.utils.safeEditOrReply(ctx, text, {
      inline_keyboard: [
        ...txRows,
        ...actionRows,
        [
          {
            text: t('schedule.back'),
            callback_data: `adminBk_list_${filterKey}_${page}`,
          },
        ],
      ],
    });
  }

  /** mode 'ask': tasdiqlash ekrani; mode 'do': o'zgartirish (super-admin handleri chaqiradi). */
  async adminBookingChange(
    ctx: MyContext,
    mode: 'ask' | 'do',
    bookingId: number,
    target: Booking_status,
    filterKey: string,
    page: number,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);

    if (mode === 'ask') {
      const b = await this.prisma.booking.findUnique({
        where: { id: bookingId },
        select: { status: true },
      });
      if (!b) return this.alertText(ctx, ADMIN_TEXT.notFound);
      if (!(BOOKING_TRANSITIONS[b.status] ?? []).includes(target)) {
        return this.alertText(ctx, ADMIN_TEXT.notAllowed);
      }

      await this.utils.safeEditOrReply(
        ctx,
        `⚠️ <b>Bron #${bookingId}</b> holati <b>${this.bookingStatusText(b.status, lang)}</b> dan <b>${this.bookingStatusText(target, lang)}</b> ga o'zgartiriladi.\n\nTasdiqlaysizmi?`,
        {
          inline_keyboard: [
            [
              {
                text: '✅ Ha',
                callback_data: `adminBk_do_${bookingId}_${target}_${filterKey}_${page}`,
              },
            ],
            [
              {
                text: t('schedule.back'),
                callback_data: `adminBk_v_${bookingId}_${filterKey}_${page}`,
              },
            ],
          ],
        },
      );
      return;
    }

    const adminChat = String(ctx.from?.id);
    const result = await this.prisma.$transaction(async (db) => {
      const b = await db.booking.findUnique({
        where: { id: bookingId },
        select: {
          status: true,
          tranzaktions: {
            where: { status: TransactionStatus.SUCCESS },
            select: { id: true },
          },
        },
      });
      if (!b) return 'not_found' as const;
      if (!(BOOKING_TRANSITIONS[b.status] ?? []).includes(target)) {
        return 'not_allowed' as const;
      }
      if (target === 'CANCELED' && b.tranzaktions.length > 0) {
        return 'has_payment' as const;
      }

      // holat hali o'zgarmagan bo'lsagina yangilanadi (ikki admin birdaniga bossa)
      const res = await db.booking.updateMany({
        where: { id: bookingId, status: b.status },
        data: { status: target },
      });
      if (res.count === 0) return 'changed' as const;

      await db.adminAudit.create({
        data: {
          adminChat,
          action: 'BOOKING_STATUS',
          entity: 'Booking',
          entityId: String(bookingId),
          before: { status: b.status },
          after: { status: target },
        },
      });
      return 'ok' as const;
    });

    const messages = {
      not_found: ADMIN_TEXT.notFound,
      not_allowed: ADMIN_TEXT.notAllowed,
      has_payment: ADMIN_TEXT.hasPayment,
      changed: ADMIN_TEXT.stateChanged,
      ok: ADMIN_TEXT.saved,
    } as const;
    await this.alertText(ctx, messages[result]);

    if (result !== 'not_found') {
      await this.adminBookingView(ctx, bookingId, filterKey, page, true, lang);
    }
  }

  async adminTxMenu(ctx: MyContext, lang: string): Promise<void> {
    const t = this.tr(lang);
    const entries = Object.entries(TX_FILTERS) as [
      TxFilterKey,
      (typeof TX_FILTERS)[TxFilterKey],
    ][];
    const counts = await Promise.all(
      entries.map(([, cfg]) =>
        this.prisma.tranzaktion.count({ where: cfg.where }),
      ),
    );

    await this.utils.safeEditOrReply(ctx, '💳 <b>Tranzaksiyalar</b>', {
      inline_keyboard: [
        ...entries.map(([key, cfg], i) => [
          {
            text: `${cfg.label} (${counts[i]})`,
            callback_data: `adminTx_list_${key}_1`,
          },
        ]),
        [{ text: t('schedule.back'), callback_data: 'admins_bookings' }],
      ],
    });
  }

  async adminTxList(
    ctx: MyContext,
    filterKey: string,
    page: number,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);
    const cfg = TX_FILTERS[filterKey as TxFilterKey];
    if (!cfg) throw new Error(`Noto'g'ri tranzaksiya filtri: ${filterKey}`);

    const total = await this.prisma.tranzaktion.count({ where: cfg.where });
    if (!total) {
      await this.alertText(ctx, ADMIN_TEXT.empty);
      return;
    }
    const totalPages = Math.ceil(total / TX_PAGE_SIZE);
    const currentPage = Math.min(Math.max(1, page), totalPages);

    const items = await this.prisma.tranzaktion.findMany({
      where: cfg.where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (currentPage - 1) * TX_PAGE_SIZE,
      take: TX_PAGE_SIZE,
      select: {
        id: true,
        amount: true,
        status: true,
        refund_status: true,
        booking_id: true,
      },
    });

    const rows: InlineKeyboardButton[][] = items.map((tx) => [
      {
        text: `${tx.refund_status === RefundStatus.PENDING ? '💸' : (TX_EMOJI[tx.status] ?? '•')} ${formatSum(tx.amount ?? 0)} · Bron #${tx.booking_id} · ${tx.id.slice(0, 6)}`,
        callback_data: `adminTx_v_${tx.id}_${filterKey}_${currentPage}`,
      },
    ]);

    await this.utils.safeEditOrReply(ctx, `${cfg.label} · ${total} ta`, {
      inline_keyboard: [
        ...rows,
        ...this.paginationRow(
          t,
          currentPage,
          totalPages,
          (p) => `adminTx_list_${filterKey}_${p}`,
        ),
        [
          {
            text: t('schedule.back'),
            callback_data:
              filterKey === 'r' ? 'admins_bookings' : 'adminTx_menu',
          },
        ],
      ],
    });
  }

  /** src: ro'yxat filtri harfi yoki 'b' (bron sahifasidan), n: sahifa yoki bron ID si. */
  async adminTxView(
    ctx: MyContext,
    txId: string,
    src: string,
    n: number,
    canEdit: boolean,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);
    const tx = await this.prisma.tranzaktion.findUnique({
      where: { id: txId },
      include: {
        booking: {
          select: {
            id: true,
            status: true,
            stadion: { select: { name: true } },
          },
        },
        user: { select: { full_name: true, phone: true } },
      },
    });
    if (!tx) {
      await this.alertText(ctx, ADMIN_TEXT.notFound);
      return;
    }

    const code = (v: string | null) =>
      v ? `<code>${escapeHtml(v)}</code>` : '—';
    const text = [
      '💳 <b>Tranzaksiya</b>',
      `<code>${tx.id}</code>`,
      `📅 Bron #${tx.booking.id} · ${escapeHtml(tx.booking.stadion.name)} · ${this.bookingStatusText(tx.booking.status, lang)}`,
      `👤 ${escapeHtml(tx.user.full_name)} · ${escapeHtml(tx.user.phone)}`,
      `💰 <b>${formatSum(tx.amount ?? 0)}</b> ${tx.currency}` +
        (tx.owner_amount != null || tx.platform_amount != null
          ? ` (egasi: ${formatSum(tx.owner_amount ?? 0)} · platforma: ${formatSum(tx.platform_amount ?? 0)})`
          : ''),
      `🏦 ${tx.provider ?? '—'} · ${tx.gateway_method ?? '—'}`,
      `📌 Holat: ${this.txStatusText(tx)}`,
      `🕒 Yaratilgan: ${formatDateTime(tx.createdAt, lang)}` +
        (tx.paid_at ? ` · To'langan: ${formatDateTime(tx.paid_at, lang)}` : ''),
      `🔎 Order: ${code(tx.provider_order_id)}`,
      `🔎 Payment: ${code(tx.provider_payment_id)}`,
      tx.refund_status
        ? `↩️ Qaytarish: ${tx.refund_status}` +
          (tx.refunded_sum != null ? ` · ${formatSum(tx.refunded_sum)}` : '') +
          (tx.refunded_at ? ` · ${formatDateTime(tx.refunded_at, lang)}` : '')
        : null,
      `🔀 Split: ${tx.split_status}` +
        (tx.split_error
          ? ` · ${escapeHtml(tx.split_error.slice(0, 200))}`
          : ''),
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    const canMarkRefunded =
      canEdit &&
      tx.status === TransactionStatus.SUCCESS &&
      tx.refund_status === RefundStatus.PENDING;

    await this.utils.safeEditOrReply(ctx, text, {
      inline_keyboard: [
        ...(canMarkRefunded
          ? [
              [
                {
                  text: '💸 Qaytarildi deb belgilash',
                  callback_data: `adminTx_ask_${tx.id}`,
                },
              ],
            ]
          : []),
        [
          {
            text: `📅 Bron #${tx.booking.id}`,
            callback_data: `adminBk_v_${tx.booking.id}_l_1`,
          },
        ],
        [
          {
            text: t('schedule.back'),
            callback_data:
              src === 'b' ? `adminBk_v_${n}_l_1` : `adminTx_list_${src}_${n}`,
          },
        ],
      ],
    });
  }

  /** Pul Paylov kabinetidan qaytarilgandan keyin belgilash. mode: 'ask' (tasdiqlash) yoki 'do'. */
  async adminTxRefund(
    ctx: MyContext,
    mode: 'ask' | 'do',
    txId: string,
    lang: string,
  ): Promise<void> {
    const t = this.tr(lang);

    if (mode === 'ask') {
      const tx = await this.prisma.tranzaktion.findUnique({
        where: { id: txId },
        select: {
          status: true,
          refund_status: true,
          amount: true,
          booking: { select: { id: true, status: true, total_price: true } },
        },
      });
      if (!tx) return this.alertText(ctx, ADMIN_TEXT.notFound);
      if (
        tx.status !== TransactionStatus.SUCCESS ||
        tx.refund_status !== RefundStatus.PENDING
      ) {
        return this.alertText(ctx, ADMIN_TEXT.stateChanged);
      }

      const amount = tx.amount ?? tx.booking.total_price;
      await this.utils.safeEditOrReply(
        ctx,
        [
          '💸 <b>Qaytarishni tasdiqlash</b>',
          '',
          `Tranzaksiya: <code>${txId}</code>`,
          `Bron: #${tx.booking.id} (${this.bookingStatusText(tx.booking.status, lang)})`,
          `Summa: <b>${formatSum(amount)}</b> so'm`,
          '',
          'Pul Paylov kabinetidan mijozga <b>qaytarilganini</b> tekshirdingizmi? Tasdiqlasangiz, tranzaksiya qaytarilgan deb belgilanadi va bu amal audit jurnaliga yoziladi.',
        ].join('\n'),
        {
          inline_keyboard: [
            [
              {
                text: '✅ Ha, qaytarilgan',
                callback_data: `adminTx_do_${txId}`,
              },
            ],
            [
              {
                text: t('schedule.back'),
                callback_data: `adminTx_v_${txId}_r_1`,
              },
            ],
          ],
        },
      );
      return;
    }

    const adminChat = String(ctx.from?.id);
    const result = await this.prisma.$transaction(async (db) => {
      const tx = await db.tranzaktion.findUnique({
        where: { id: txId },
        select: {
          status: true,
          refund_status: true,
          amount: true,
          booking_id: true,
          booking: { select: { total_price: true } },
        },
      });
      if (!tx) return 'not_found' as const;
      if (
        tx.status !== TransactionStatus.SUCCESS ||
        tx.refund_status !== RefundStatus.PENDING
      ) {
        return 'changed' as const;
      }
      const amount = tx.amount ?? tx.booking.total_price;
      if (!amount) return 'no_amount' as const;

      const res = await db.tranzaktion.updateMany({
        where: {
          id: txId,
          status: TransactionStatus.SUCCESS,
          refund_status: RefundStatus.PENDING,
        },
        data: {
          refund_status: REFUND_DONE,
          refunded_sum: amount,
          refunded_at: new Date(),
        },
      });
      if (res.count === 0) return 'changed' as const;

      // bron REFUND_PENDING da turgan bo'lsa, REFUNDED ga o'tadi (REFUNDED bo'lsa o'zgarmaydi)
      await db.booking.updateMany({
        where: { id: tx.booking_id, status: 'REFUND_PENDING' },
        data: { status: 'REFUNDED' },
      });

      await db.adminAudit.create({
        data: {
          adminChat,
          action: 'TX_REFUND_DONE',
          entity: 'Tranzaktion',
          entityId: txId,
          before: { refund_status: RefundStatus.PENDING },
          after: { refund_status: REFUND_DONE, refunded_sum: amount },
        },
      });
      return 'ok' as const;
    });

    const messages = {
      not_found: ADMIN_TEXT.notFound,
      changed: ADMIN_TEXT.stateChanged,
      no_amount: ADMIN_TEXT.noAmount,
      ok: ADMIN_TEXT.saved,
    } as const;
    await this.alertText(ctx, messages[result]);

    if (result !== 'not_found') {
      await this.adminTxView(ctx, txId, 'r', 1, true, lang);
    }
  }

  async payoutPanel(ctx: MyContext, ownerId: number) {
    const lang = await this.utils.langs(ctx);
    const t = this.tr(lang);

    if (ctx.session.admin_step === 'payout_partner') {
      ctx.session.admin_step = null;
      ctx.session.ownerId = null;
    }

    const owner = await this.prisma.owners.findUniqueOrThrow({
      where: { id: ownerId },
      select: {
        id: true,
        full_name: true,
        phone: true,
        payout_status: true,
        paylov_partner_id: true,
      },
    });

    const text = t('payout.panel', {
      name: escapeHtml(owner.full_name),
      phone: escapeHtml(owner.phone),
      status: `${PAYOUT_ICON[owner.payout_status]} ${t(`payout.status.${owner.payout_status}`)}`,
      hint: t(`payout.hint.${owner.payout_status}`),
      partner: owner.paylov_partner_id
        ? `<code>${escapeHtml(String(owner.paylov_partner_id))}</code>`
        : t('payout.no_partner'),
    });

    await this.utils.safeEditOrReply(ctx, text, {
      inline_keyboard: [
        ...NEXT[owner.payout_status].map((s) => [
          {
            text: t(`payout.action.${s}`),
            callback_data:
              s === 'REJECTED'
                ? `adm_po_${owner.id}_ask`
                : `adm_po_${owner.id}_${s}`,
          },
        ]),
        [
          {
            text: t('schedule.back'),
            callback_data: `AdminPanel_Owner_detels_${owner.id}_1`,
          },
        ],
      ],
    });
  }

  async setPayoutStatus(
    ctx: MyContext,
    ownerId: number,
    status: PayoutStatus,
    partnerId?: string,
  ) {
    const t = this.tr(await this.utils.langs(ctx));

    if (status === 'ACTIVE' && !partnerId) {
      ctx.session.admin_step = 'payout_partner';
      ctx.session.ownerId = ownerId;
      await this.utils.safeEditOrReply(
        ctx,
        t('payout.ask_partner', { id: ownerId }),
      );
      return;
    }

    const from = (Object.keys(NEXT) as PayoutStatus[]).filter((s) =>
      NEXT[s].includes(status),
    );

    const owner = await this.prisma.$transaction(async (db) => {
      const before = await db.owners.findUnique({
        where: { id: ownerId },
        select: { payout_status: true, paylov_partner_id: true, chatID: true },
      });
      if (!before) return null;

      const res = await db.owners.updateMany({
        where: { id: ownerId, payout_status: { in: from } },
        data: {
          payout_status: status,
          ...(partnerId ? { paylov_partner_id: partnerId } : {}),
          ...(status === 'REJECTED' ? { paylov_partner_id: null } : {}),
        },
      });
      if (res.count === 0) return null;

      await db.adminAudit.create({
        data: {
          adminChat: String(ctx.from?.id),
          action: 'PAYOUT_STATUS',
          entity: 'Owners',
          entityId: String(ownerId),
          before: {
            payout_status: before.payout_status,
            paylov_partner_id: before.paylov_partner_id,
          },
          after: {
            payout_status: status,
            paylov_partner_id: partnerId ?? before.paylov_partner_id,
          },
        },
      });
      return { id: ownerId, chatID: before.chatID };
    });

    if (owner) {
      if (status !== 'NONE') await this.notifyOwnerAboutPayout(owner, status);
      await this.toast(ctx, t('payout.saved'));
    } else {
      await this.toast(ctx, t('payout.changed'), true);
    }
    await this.payoutPanel(ctx, ownerId);
  }
  async payoutRejectAsk(ctx: MyContext, ownerId: number) {
    const t = this.tr(await this.utils.langs(ctx));
    const owner = await this.prisma.owners.findUniqueOrThrow({
      where: { id: ownerId },
      select: { full_name: true, payout_status: true },
    });

    if (!NEXT[owner.payout_status].includes('REJECTED')) {
      await this.toast(ctx, t('payout.changed'), true);
      await this.payoutPanel(ctx, ownerId);
      return;
    }

    const text =
      t('payout.reject_confirm', { name: escapeHtml(owner.full_name) }) +
      (owner.payout_status === 'ACTIVE'
        ? `\n\n${t('payout.reject_confirm_active')}`
        : '');

    await this.utils.safeEditOrReply(ctx, text, {
      inline_keyboard: [
        [
          {
            text: t('payout.reject_yes'),
            callback_data: `adm_po_${ownerId}_REJECTED`,
          },
        ],
        [{ text: t('payout.reject_no'), callback_data: `adm_po_${ownerId}` }],
      ],
    });
  }
  private async toast(ctx: MyContext, text: string, alert = false) {
    if (ctx.callbackQuery) {
      await ctx
        .answerCbQuery(text, { show_alert: alert })
        .catch(() => undefined);
    } else {
      await ctx.reply(text).catch(() => undefined);
    }
  }
  private async notifyOwnerAboutPayout(
    owner: { id: number; chatID: string },
    status: PayoutStatus,
  ): Promise<void> {
    try {
      const session = await this.prisma.sesion.findUnique({
        where: { chat_id: owner.chatID },
        select: { lang: true },
      });
      const lang = (NOTIFY_LANGS as readonly string[]).includes(
        session?.lang ?? '',
      )
        ? session!.lang
        : 'uz';

      const translations = Object.fromEntries(
        NOTIFY_LANGS.map((l) => [
          l,
          {
            title: this.i18n.translate('payout.notify.title', { lang: l }),
            message: this.i18n.translate(`payout.notify.${status}`, {
              lang: l,
            }),
          },
        ]),
      );

      const notification = await this.prisma.notification.create({
        data: {
          ownerId: owner.id,
          type: NotificationType.PAYMENT_RECEIVED,
          translations,
        },
      });
      await this.notificationService.sendNotification(
        owner.chatID,
        notification.id,
      );
    } catch (error) {
      this.logger.error(
        `Payout bildirishnomasi yuborilmadi: owner=${owner.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
