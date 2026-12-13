import { Injectable, Logger } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { PayoutStatus, TransactionStatus } from '@prisma/client';
import { InlineKeyboardButton as Button } from 'telegraf/types';
import { PrismaService } from 'src/prisma/prisma.service';
import { UtilisService, formatSum } from 'src/utils/utile.service';
import { MyContext } from 'src/helpers/bot.sesion';
import { ErrorContext } from 'src/helpers/interface/enum';
import { escapeHtml } from 'src/helpers/stadions';
import { buildReportXlsx } from 'src/helpers/report-xlsx';
import { formatDate, formatDateTime } from 'src/helpers/dateFormat';

import { paginate, pagerRow } from 'src/helpers/pagination';
import {
  bar,
  bucketKeys,
  localKey,
  padL,
  padR,
  Period,
  periodRange,
  Row,
} from 'src/helpers/owner.reports';

type View = 'o' | 's' | 'd' | 'h' | 'm' | 'c' | 'r';
type T = (key: string, args?: Record<string, unknown>) => string;
interface Out {
  text: string;
  rows?: Button[][];
  pager?: Button[];
}

const PERIODS: Period[] = ['d', 'w', 'm', 'q', 'y'];
const MAX_ROWS = 20_000;
const sum = (rows: Row[], f: (r: Row) => number) =>
  rows.reduce((s, r) => s + f(r), 0);
const pre = (lines: string[]) =>
  lines.length ? `<pre>${escapeHtml(lines.join('\n'))}</pre>` : '';
const money = (n: number) => formatSum(n);
const shortName = (s: string) => {
  const p = s.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0];
};

@Injectable()
export class OwnerReportService {
  private readonly logger = new Logger(OwnerReportService.name);
  private readonly lastExport = new Map<number, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly utils: UtilisService,
    private readonly i18n: I18nService,
  ) {}

  private tr(lang: string): T {
    return (key, args) =>
      this.i18n.translate(`payout_report.${key}`, { lang, args }) as string;
  }

  /** Faqat faol stadion egasi va ulangan online to'lov. Tugmani shu yerda tasdiqlaydi. */
  private async guard(ctx: MyContext, t: T, answer = true) {
    const owner = await this.prisma.owners.findFirst({
      where: { chatID: String(ctx.from!.id) },
      select: {
        id: true,
        status: true,
        payout_status: true,
        paylov_partner_id: true,
      },
    });
    const ok =
      owner?.status === 'ACTIVE' &&
      owner.payout_status === PayoutStatus.ACTIVE &&
      !!owner.paylov_partner_id;

    if (ctx.callbackQuery && (answer || !ok)) {
      await ctx
        .answerCbQuery(ok ? undefined : t('no_access'), { show_alert: !ok })
        .catch(() => undefined);
    }
    if (!ok) {
      this.logger.warn(`Hisobotga ruxsatsiz urinish: userId=${ctx.from?.id}`);
      return null;
    }
    return owner!;
  }

  // ───────────────────────── Ma'lumot yuklash ─────────────────────────

  private async load(
    ownerId: number,
    from: Date,
    to: Date,
    stadionId?: number,
  ): Promise<Row[]> {
    const txs = await this.prisma.tranzaktion.findMany({
      where: {
        status: TransactionStatus.SUCCESS,
        booking: {
          stadion: {
            owner_id: ownerId,
            ...(stadionId ? { id: stadionId } : {}),
          },
        },
        OR: [
          { paid_at: { gte: from, lte: to } },
          { paid_at: null, createdAt: { gte: from, lte: to } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: MAX_ROWS,
      select: {
        paid_at: true,
        createdAt: true,
        refunded_at: true,
        refunded_sum: true,
        owner_amount: true,
        provider: true,
        gateway_method: true,
        provider_payment_id: true,
        user: { select: { id: true, full_name: true } },
        booking: {
          select: {
            date: true,
            start_time: true,
            end_time: true,
            total_price: true,
            stadion: { select: { id: true, name: true } },
          },
        },
      },
    });
    const cap = (s: string) =>
      s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;

    return txs.map((x) => ({
      paidAt: x.paid_at ?? x.createdAt,
      refunded: x.refunded_at != null,
      price: Number(x.booking.total_price),
      refundedSum: Number(x.refunded_sum ?? 0),
      ownerAmount: x.owner_amount != null ? Number(x.owner_amount) : null,
      method: cap(x.gateway_method || String(x.provider ?? '')) || '—',
      stadionId: x.booking.stadion.id,
      stadion: x.booking.stadion.name,
      userId: x.user.id,
      userName: x.user.full_name,
      date: x.booking.date,
      start: x.booking.start_time,
      end: x.booking.end_time,
      paymentId: x.provider_payment_id,
    }));
  }

  // ───────────────────────── Asosiy render ─────────────────────────

  async render(ctx: MyContext, view: View, period: Period, n: number) {
    try {
      const lang = await this.utils.langs(ctx);
      const t = this.tr(lang);
      const owner = await this.guard(ctx, t);
      if (!owner) return;

      const r = periodRange(period);

      // bitta stadion hisoboti (faqat umumiy ko'rinishda)
      let stadionId = 0;
      let stadionName = '';
      if (view === 'o' && n > 0) {
        const s = await this.prisma.stadion.findFirst({
          where: { id: n, owner_id: owner.id },
          select: { id: true, name: true },
        });
        if (s) {
          stadionId = s.id;
          stadionName = s.name;
        }
      }

      const rows = await this.load(
        owner.id,
        r.from,
        r.to,
        stadionId || undefined,
      );
      const range =
        period === 'd'
          ? formatDate(r.from, lang)
          : `${formatDate(r.from, lang)} – ${formatDate(r.to, lang)}`;
      const head = t('head', {
        title: t(`title.${view}`),
        period: t(`p.${period}`),
        range,
        stadion: stadionName
          ? t('stadion_line', { name: escapeHtml(stadionName) })
          : '',
      });

      let out: Out;
      switch (view) {
        case 'o': {
          const prev = await this.load(
            owner.id,
            r.prevFrom,
            r.prevTo,
            stadionId || undefined,
          );
          out = this.overview(t, rows, prev, head);
          break;
        }
        case 's':
          out = await this.stadiums(owner.id, t, rows, head, period, n);
          break;
        case 'd':
          out = this.days(t, rows, head, period, r, n);
          break;
        case 'h':
          out = this.hours(t, rows, head, n);
          break;
        case 'm':
          out = this.methods(t, rows, head, n);
          break;
        case 'c':
          out = await this.customers(owner.id, t, rows, head, r.from, n);
          break;
        default:
          out = this.refunds(t, lang, rows, head, n, period);
      }

      // Tugmalar: davr tanlash, ichki tugmalar, sahifalash, pastki tugmalar
      const kb: Button[][] = [
        PERIODS.map((p) => ({
          text: p === period ? `• ${t(`pl.${p}`)} •` : t(`pl.${p}`),
          callback_data: `rp_${view}_${p}_${view === 'o' ? stadionId : 1}`,
        })),
      ];
      if (out.rows) kb.push(...out.rows);
      if (out.pager?.length) kb.push(out.pager);

      if (view === 'o') {
        if (stadionId) {
          kb.push([{ text: t('back_all'), callback_data: `rp_o_${period}_0` }]);
        }
        const sec = (v: string): Button => ({
          text: t(`sec.${v}`),
          callback_data: `rp_${v}_${period}_1`,
        });
        kb.push(
          [sec('s'), sec('d')],
          [sec('h'), sec('m')],
          [sec('c'), sec('r')],
        );
        kb.push([{ text: t('sec.x'), callback_data: `rp_xs` }]);
        kb.push([
          {
            text: this.i18n.translate('schedule.back', { lang }) as string,
            callback_data: 'owner_payout',
          },
        ]);
      } else {
        kb.push([
          { text: t('back_report'), callback_data: `rp_o_${period}_0` },
        ]);
      }

      await this.utils.safeEditOrReply(ctx, out.text, { inline_keyboard: kb });
    } catch (error) {
      await this.utils.errorFunction(ctx, error, ErrorContext.OWNER);
    }
  }

  // ───────────────────────── Bo'limlar ─────────────────────────

  private change(cur: number, prev: number): string {
    if (!prev) return cur ? '🆕' : '—';
    const p = Math.round(((cur - prev) / prev) * 100);
    return p === 0 ? '▬ 0%' : p > 0 ? `▲ ${p}%` : `▼ ${Math.abs(p)}%`;
  }

  private overview(t: T, rows: Row[], prev: Row[], head: string): Out {
    const live = rows.filter((r) => !r.refunded);
    const refunded = rows.filter((r) => r.refunded);
    const revenue = sum(live, (r) => r.price);
    const prevRevenue = sum(
      prev.filter((r) => !r.refunded),
      (r) => r.price,
    );
    // "Sizga tushadigan" faqat hamma to'lovda summa aniq bo'lsa ko'rsatiladi
    const hasNet = live.length > 0 && live.every((r) => r.ownerAmount !== null);

    return {
      text: `${head}\n\n${t('overview', {
        revenue: money(revenue),
        change: this.change(revenue, prevRevenue),
        prev: money(prevRevenue),
        net: hasNet
          ? t('net_block', { net: money(sum(live, (r) => r.ownerAmount ?? 0)) })
          : '',
        count: live.length,
        avg: money(live.length ? Math.round(revenue / live.length) : 0),
        refCount: refunded.length,
        refSum: money(sum(refunded, (r) => r.refundedSum)),
      })}`,
    };
  }

  private async stadiums(
    ownerId: number,
    t: T,
    rows: Row[],
    head: string,
    period: Period,
    page: number,
  ): Promise<Out> {
    const all = await this.prisma.stadion.findMany({
      where: { owner_id: ownerId },
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    const live = rows.filter((r) => !r.refunded);
    const stats = all
      .map((s) => {
        const mine = live.filter((r) => r.stadionId === s.id);
        return { id: s.id, name: s.name, sum: sum(mine, (r) => r.price) };
      })
      .sort((a, b) => b.sum - a.sum);

    if (!stats.length) return { text: `${head}\n\n${t('empty')}` };

    const total = sum(live, (r) => r.price);
    const max = stats[0].sum;
    const pg = paginate(stats, page, 5);
    const offset = (pg.page - 1) * 5;
    const lines = pg.items.map(
      (s, i) =>
        `${padL(offset + i + 1, 2)}. ${padR(s.name, 10)} ${padL(money(s.sum), 10)} ${bar(s.sum, max, 6)} ${padL(total ? Math.round((s.sum / total) * 100) : 0, 3)}%`,
    );

    return {
      text: `${head}\n\n${pre(lines)}`,
      rows: pg.items.map((s) => [
        {
          text: `🏟 ${s.name.slice(0, 28)}`,
          callback_data: `rp_o_${period}_${s.id}`,
        },
      ]),
      pager: pagerRow(pg.page, pg.totalPages, (p) => `rp_s_${period}_${p}`),
    };
  }

  private bucketLabel(key: string, monthly: boolean, t: T): string {
    if (monthly) return padR(`${key.slice(5)}.${key.slice(0, 4)}`, 8);
    const wd = new Date(`${key}T00:00:00Z`).getUTCDay();
    return padR(`${t(`wd.${wd}`)} ${key.slice(8)}.${key.slice(5, 7)}`, 8);
  }

  private days(
    t: T,
    rows: Row[],
    head: string,
    period: Period,
    r: { from: Date; to: Date },
    page: number,
  ): Out {
    const live = rows.filter((x) => !x.refunded);
    if (!live.length) return { text: `${head}\n\n${t('empty')}` };

    const monthly = period === 'q' || period === 'y';
    const map = new Map<string, number>();
    for (const x of live) {
      const k = localKey(x.paidAt, monthly);
      map.set(k, (map.get(k) ?? 0) + x.price);
    }
    const data = bucketKeys(r.from, r.to, monthly).map((k) => ({
      k,
      sum: map.get(k) ?? 0,
    }));
    const max = Math.max(...data.map((d) => d.sum), 0);
    const best = data.reduce((a, b) => (b.sum > a.sum ? b : a), data[0]);

    const pg = paginate([...data].reverse(), page, monthly ? 6 : 7);
    const lines = pg.items.map(
      (d) =>
        `${this.bucketLabel(d.k, monthly, t)} ${bar(d.sum, max, 8)} ${padL(d.sum ? money(d.sum) : '-', 10)}`,
    );

    return {
      text: `${head}\n\n${t('best_day', {
        label: this.bucketLabel(best.k, monthly, t).trim(),
        sum: money(best.sum),
      })}\n\n${pre(lines)}`,
      pager: pagerRow(pg.page, pg.totalPages, (p) => `rp_d_${period}_${p}`),
    };
  }

  private hours(t: T, rows: Row[], head: string, page: number): Out {
    const live = rows.filter((x) => !x.refunded);
    if (!live.length) return { text: `${head}\n\n${t('empty')}` };

    const byHour = new Map<string, number>();
    const byDay = [0, 0, 0, 0, 0, 0, 0];
    for (const x of live) {
      const h = x.start.slice(0, 2);
      byHour.set(h, (byHour.get(h) ?? 0) + 1);
      byDay[x.date.getUTCDay()]++;
    }
    const hours = [...byHour.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([h, c]) => ({ h: `${h}:00`, c }));
    const maxH = Math.max(...hours.map((x) => x.c));
    const best = hours.reduce((a, b) => (b.c > a.c ? b : a));
    const quiet = hours.reduce((a, b) => (b.c < a.c ? b : a));

    const pg = paginate(hours, page, 8);
    const lines = pg.items.map(
      (x) => `${x.h}  ${bar(x.c, maxH, 10)} ${padL(x.c, 3)}`,
    );

    const maxD = Math.max(...byDay);
    const weekdays =
      pg.page === 1
        ? `${t('hours_wd')}\n${pre([1, 2, 3, 4, 5, 6, 0].map((d) => `${padR(t(`wd.${d}`), 3)} ${bar(byDay[d], maxD, 10)} ${padL(byDay[d], 3)}`))}\n`
        : '';

    return {
      text:
        `${head}\n\n${t('hours_best', { hour: best.h, count: best.c })}\n` +
        (quiet.h !== best.h
          ? `${t('hours_quiet', { hour: quiet.h, count: quiet.c })}\n`
          : '') +
        `\n${weekdays}\n${t('hours_list')}\n${pre(lines)}`,
      pager: pagerRow(pg.page, pg.totalPages, (p) => `rp_h_${'m'}_${p}`),
    };
  }

  private methods(t: T, rows: Row[], head: string, page: number): Out {
    const live = rows.filter((x) => !x.refunded);
    if (!live.length) return { text: `${head}\n\n${t('empty')}` };

    const m = new Map<string, number>();
    for (const x of live) m.set(x.method, (m.get(x.method) ?? 0) + 1);
    const list = [...m.entries()].sort((a, b) => b[1] - a[1]);

    const pg = paginate(list, page, 6);
    const w = Math.min(14, Math.max(...pg.items.map(([name]) => name.length)));
    const lines = pg.items.map(
      ([name, c]) =>
        `${padR(name, w)} ${bar(c, list[0][1], 6)} ${padL(Math.round((c / live.length) * 100), 3)}% ${padL(c, 4)}`,
    );

    return {
      text: `${head}\n\n${t('methods_total', { count: live.length })}\n${pre(lines)}`,
      pager: pagerRow(pg.page, pg.totalPages, (p) => `rp_m_${'m'}_${p}`),
    };
  }

  private async customers(
    ownerId: number,
    t: T,
    rows: Row[],
    head: string,
    from: Date,
    page: number,
  ): Promise<Out> {
    const live = rows.filter((x) => !x.refunded);
    if (!live.length) return { text: `${head}\n\n${t('empty')}` };

    const by = new Map<number, { name: string; count: number; sum: number }>();
    for (const x of live) {
      const c = by.get(x.userId) ?? {
        name: shortName(x.userName),
        count: 0,
        sum: 0,
      };
      c.count++;
      c.sum += x.price;
      by.set(x.userId, c);
    }

    // davrdan oldin ham to'lagan mijozlar = qaytib kelganlar
    const prior = await this.prisma.tranzaktion.findMany({
      where: {
        status: TransactionStatus.SUCCESS,
        refunded_at: null,
        booking: { stadion: { owner_id: ownerId } },
        OR: [
          { paid_at: { lt: from } },
          { paid_at: null, createdAt: { lt: from } },
        ],
      },
      select: { user: { select: { id: true } } },
      take: MAX_ROWS,
    });
    const priorSet = new Set(prior.map((p) => p.user.id));

    const list = [...by.entries()].sort((a, b) => b[1].sum - a[1].sum);
    const returning = list.filter(
      ([id, c]) => priorSet.has(id) || c.count >= 2,
    ).length;

    const pg = paginate(list, page, 5);
    const offset = (pg.page - 1) * 5;
    const lines = pg.items.map(
      ([, c], i) =>
        `${padL(offset + i + 1, 2)}. ${padR(c.name, 12)} ${padL(c.count, 2)} ${t('times')} ${padL(money(c.sum), 10)}`,
    );

    return {
      text: `${head}\n\n${t('customers', {
        total: list.length,
        fresh: list.length - returning,
        back: returning,
        rate: Math.round((returning / list.length) * 100),
      })}\n${pre(lines)}`,
      pager: pagerRow(pg.page, pg.totalPages, (p) => `rp_c_${'m'}_${p}`),
    };
  }

  private refunds(
    t: T,
    lang: string,
    rows: Row[],
    head: string,
    page: number,
    period: Period,
  ): Out {
    const list = rows.filter((x) => x.refunded);
    if (!list.length) return { text: `${head}\n\n${t('empty')}` };

    const back = sum(list, (x) => x.refundedSum);
    const kept = sum(list, (x) => Math.max(0, x.price - x.refundedSum));
    const pg = paginate(list, page, 4);

    const items = pg.items
      .map((x) =>
        t('refund_item', {
          date: formatDate(x.paidAt, lang),
          stadion: escapeHtml(x.stadion),
          paid: money(x.price),
          back: money(x.refundedSum),
          kept: money(Math.max(0, x.price - x.refundedSum)),
        }),
      )
      .join('\n\n');

    return {
      text: `${head}\n\n${t('refunds', { count: list.length, back: money(back), kept: money(kept) })}\n\n${items}`,
      pager: pagerRow(pg.page, pg.totalPages, (p) => `rp_r_${period}_${p}`),
    };
  }

  /** Davr tanlash ekrani */
  async exportMenu(ctx: MyContext) {
    try {
      const lang = await this.utils.langs(ctx);
      const t = this.tr(lang);
      const owner = await this.guard(ctx, t);
      if (!owner) return;

      const btn = (p: Period): Button => ({
        text: t(`p.${p}`),
        callback_data: `rp_x_${p}`,
      });
      await this.utils.safeEditOrReply(ctx, t('export_menu'), {
        inline_keyboard: [
          [btn('d'), btn('w')],
          [btn('m'), btn('q')],
          [btn('y')],
          [{ text: t('back_report'), callback_data: 'rp_o_m_0' }],
        ],
      });
    } catch (error) {
      await this.utils.errorFunction(ctx, error, ErrorContext.OWNER);
    }
  }

  /** Tanlangan davr uchun fayl. Ma'lumot bo'lmasa ogohlantirish chiqadi va fayl yaratilmaydi. */
  async exportXlsx(ctx: MyContext, period: Period) {
    try {
      const lang = await this.utils.langs(ctx);
      const t = this.tr(lang);
      const owner = await this.guard(ctx, t, false);
      if (!owner) return;
      const toast = (text: string, alert = false) =>
        ctx.answerCbQuery(text, { show_alert: alert }).catch(() => undefined);

      if (Date.now() - (this.lastExport.get(ctx.from!.id) ?? 0) < 15_000) {
        await toast(t('wait'), true);
        return;
      }

      const r = periodRange(period);
      const rows = await this.load(owner.id, r.from, r.to);
      if (!rows.length) {
        await toast(t('export_empty', { period: t(`p.${period}`) }), true);
        return;
      }

      this.lastExport.set(ctx.from!.id, Date.now());
      await toast(t('export_preparing'));

      const keys = [
        'sheetSummary',
        'sheetPayments',
        'title',
        'period',
        'generated',
        'sSummary',
        'metric',
        'value',
        'mRevenue',
        'mNet',
        'mCount',
        'mAvg',
        'mRefCount',
        'mRefSum',
        'mKept',
        'sStadium',
        'sMethod',
        'sDay',
        'stadium',
        'method',
        'date',
        'count',
        'amount',
        'share',
        'total',
        'no',
        'time',
        'customer',
        'net',
        'paidAt',
        'status',
        'paymentId',
        'paid',
        'refunded',
      ];
      const L = Object.fromEntries(keys.map((k) => [k, t(`xl.${k}`)]));
      const rangeText =
        period === 'd'
          ? formatDate(r.from, lang)
          : `${formatDate(r.from, lang)} – ${formatDate(r.to, lang)}`;

      const file = await buildReportXlsx({
        rows,
        L,
        periodName: t(`p.${period}`),
        rangeText,
        generatedAt: formatDateTime(new Date(), lang),
        monthly: period === 'q' || period === 'y',
      });

      const safe = (s: string): string =>
        s.trim().replace(/[^\p{L}\p{N}-]+/gu, '_');
      const stamp = localKey(new Date()).split('-').reverse().join('-');

      await ctx.replyWithDocument(
        {
          source: file,
          filename: `${safe(t('xl.file'))}_${safe(t(`p.${period}`))}_${stamp}.xlsx`,
        },
        {
          caption: t('export_caption', {
            period: t(`p.${period}`),
            range: rangeText,
          }),
          parse_mode: 'HTML',
        },
      );
    } catch (error) {
      await this.utils.errorFunction(ctx, error, ErrorContext.OWNER);
    }
  }
}
