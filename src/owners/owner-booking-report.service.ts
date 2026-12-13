import { Injectable } from '@nestjs/common';
import { Booking_status, Prisma } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';
import {
  NamedCount,
  OwnerReport,
  ReportPeriod,
  ReportRange,
  Translate,
  resolveRange,
} from './owner-report.types';
import {
  BookingRow,
  buildBookingsXlsx,
  XLS_LABEL_KEYS,
} from './owner-booking-report.xlsx';

const DAY = 86_400_000;
const MAX_EXCEL_ROWS = 20_000;

const ACTIVE: Booking_status[] = ['PENDING', 'CONFIRMED', 'PAID'];
const CANCELLED: Booking_status[] = [
  'CANCELED',
  'NOSHOW',
  'REFUND_PENDING',
  'REFUNDED',
];
const COUNTED: Booking_status[] = ['PENDING', 'CONFIRMED', 'PAID', 'COMPLETED'];

type Price = number | Prisma.Decimal | null;
const num = (v: Price | undefined): number => (v == null ? 0 : Number(v));
const pad = (n: number): string => String(n).padStart(2, '0');
const fmtDay = (ms: number): string => {
  const d = new Date(ms);
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}`;
};
const pct = (cur: number, prev: number): number | null =>
  prev === 0 ? null : ((cur - prev) / prev) * 100;

interface StatusRow {
  status: Booking_status;
  _count: { _all: number };
  _sum: { total_price: Price };
}
const countOf = (rows: StatusRow[], s: Booking_status[]): number =>
  rows
    .filter((r) => s.includes(r.status))
    .reduce((a, r) => a + r._count._all, 0);
const sumOf = (rows: StatusRow[], s: Booking_status[]): number =>
  rows
    .filter((r) => s.includes(r.status))
    .reduce((a, r) => a + num(r._sum.total_price), 0);

@Injectable()
export class Owner_booking_ReportService {
  constructor(private readonly prisma: PrismaService) {}

  async getReport(ownerId: number, period: ReportPeriod): Promise<OwnerReport> {
    const range = resolveRange(period);
    const base: Prisma.BookingWhereInput = { stadion: { owner_id: ownerId } };
    const inRange: Prisma.BookingWhereInput = {
      ...base,
      date: { gte: range.from, lt: range.to },
    };
    const inPrev: Prisma.BookingWhereInput = {
      ...base,
      date: { gte: range.prevFrom, lt: range.prevTo },
    };
    const counted: Prisma.BookingWhereInput = {
      ...inRange,
      status: { in: COUNTED },
    };

    const [byStatus, prevByStatus, byStadion, byDate, bySlot, customerRows] =
      await Promise.all([
        this.prisma.booking.groupBy({
          by: ['status'],
          where: inRange,
          _count: { _all: true },
          _sum: { total_price: true },
        }),
        this.prisma.booking.groupBy({
          by: ['status'],
          where: inPrev,
          _count: { _all: true },
          _sum: { total_price: true },
        }),
        this.prisma.booking.groupBy({
          by: ['stadion_id', 'status'],
          where: inRange,
          _count: { _all: true },
          _sum: { total_price: true },
        }),
        this.prisma.booking.groupBy({
          by: ['date'],
          where: counted,
          _count: { _all: true },
        }),
        this.prisma.booking.groupBy({
          by: ['start_time'],
          where: counted,
          _count: { _all: true },
        }),
        // Mijozlar: onlayn bronlarda ism va telefon `user` da, qo'lda kiritilganlarda `customer_*` da
        this.prisma.booking.findMany({
          where: counted,
          take: MAX_EXCEL_ROWS,
          select: {
            customer_name: true,
            customer_phone: true,
            user: { select: { id: true, full_name: true, phone: true } },
          },
        }),
      ]);

    // --- Umumiy ko'rsatkichlar ---
    const completed = countOf(byStatus, ['COMPLETED']);
    const cancelled = countOf(byStatus, CANCELLED);
    const total = byStatus.reduce((a, r) => a + r._count._all, 0);
    const revenue = sumOf(byStatus, ['COMPLETED']);

    // --- Oldingi davr bilan taqqoslash ---
    const prevCompleted = countOf(prevByStatus, ['COMPLETED']);
    const prevRevenue = sumOf(prevByStatus, ['COMPLETED']);

    // --- Stadionlar ---
    const perStadion = new Map<number, { count: number; revenue: number }>();
    for (const r of byStadion) {
      const cur = perStadion.get(r.stadion_id) ?? { count: 0, revenue: 0 };
      if (COUNTED.includes(r.status)) cur.count += r._count._all;
      if (r.status === 'COMPLETED') cur.revenue += num(r._sum.total_price);
      perStadion.set(r.stadion_id, cur);
    }
    const names = await this.prisma.stadion.findMany({
      where: { id: { in: [...perStadion.keys()] }, owner_id: ownerId },
      select: { id: true, name: true },
    });
    const nameOf = new Map(names.map((s) => [s.id, s.name]));
    const stadions = [...perStadion.entries()]
      .map(([id, v]) => ({ id, name: nameOf.get(id) ?? `#${id}`, ...v }))
      .sort((a, b) => b.revenue - a.revenue || b.count - a.count);

    // --- Vaqt oralig'lari ---
    const slots = bySlot
      .map((r) => ({ time: String(r.start_time), count: r._count._all }))
      .sort((a, b) => a.time.localeCompare(b.time));
    const topSlots = [...slots].sort((a, b) => b.count - a.count).slice(0, 3);

    // --- Mijozlar ---
    const byCustomer = new Map<
      string,
      { name: string | null; phone: string | null; count: number }
    >();
    for (const b of customerRows) {
      const phone = b.user?.phone ?? b.customer_phone;
      const name = b.user?.full_name ?? b.customer_name;
      // onlayn mijoz user.id bo'yicha, qo'lda kiritilgan telefon yoki ism bo'yicha guruhlanadi
      const key = b.user ? `u${b.user.id}` : (phone ?? `n:${name ?? ''}`);
      const cur = byCustomer.get(key) ?? { name, phone, count: 0 };
      cur.count++;
      byCustomer.set(key, cur);
    }
    const customerList = [...byCustomer.values()];
    const customers = {
      unique: customerList.length,
      repeat: customerList.filter((c) => c.count > 1).length,
      top: [...customerList].sort((a, b) => b.count - a.count).slice(0, 3),
    };

    // --- Grafik ---
    const chart: NamedCount[] =
      range.period === 'today'
        ? slots.map((s) => ({ label: s.time, value: s.count }))
        : this.bucketize(
            range,
            byDate.map((d) => ({ ms: d.date.getTime(), count: d._count._all })),
          );

    return {
      range,
      totals: {
        total,
        completed,
        active: countOf(byStatus, ACTIVE),
        cancelled,
        cancelRate: total ? Math.round((cancelled / total) * 1000) / 10 : 0,
        revenue,
        pendingRevenue: sumOf(byStatus, ACTIVE),
        avgCheck: completed ? Math.round(revenue / completed) : 0,
      },
      growth: {
        bookings: pct(completed, prevCompleted),
        revenue: pct(revenue, prevRevenue),
      },
      stadions,
      topSlots,
      customers,
      chart,
    };
  }

  /** week: kunlar, month: 7 kunlik bo'laklar, year: oylar */
  private bucketize(
    range: ReportRange,
    rows: { ms: number; count: number }[],
  ): NamedCount[] {
    const from = range.from.getTime();
    const to = range.to.getTime();
    const edges: number[] = [];

    if (range.period === 'year') {
      let d = new Date(from);
      while (d.getTime() < to) {
        edges.push(d.getTime());
        d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      }
    } else {
      const step = range.period === 'month' ? 7 * DAY : DAY;
      for (let t = from; t < to; t += step) edges.push(t);
    }

    return edges.map((start, i) => {
      const end = Math.min(edges[i + 1] ?? to, to);
      let label: string;
      if (range.period === 'year') {
        const d = new Date(start);
        label = `${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
      } else if (end - start > DAY) {
        label = `${fmtDay(start)}–${fmtDay(end - DAY)}`;
      } else {
        label = fmtDay(start);
      }
      const value = rows
        .filter((r) => r.ms >= start && r.ms < end)
        .reduce((a, r) => a + r.count, 0);
      return { label, value };
    });
  }

  // ---------------------------------------------------------------- Excel

  async loadRows(ownerId: number, period: ReportPeriod): Promise<BookingRow[]> {
    const range = resolveRange(period);
    const list = await this.prisma.booking.findMany({
      where: {
        stadion: { owner_id: ownerId },
        date: { gte: range.from, lt: range.to },
      },
      orderBy: [{ date: 'asc' }, { start_time: 'asc' }],
      take: MAX_EXCEL_ROWS,
      select: {
        user: { select: { full_name: true, phone: true } },
        id: true,
        date: true,
        start_time: true,
        end_time: true,
        status: true,
        total_price: true,
        customer_name: true,
        customer_phone: true,
        createdAt: true,
        stadion: { select: { name: true } },
      },
    });

    return list.map((b) => ({
      id: b.id,
      date: b.date,
      start: String(b.start_time),
      end: String(b.end_time),
      stadion: b.stadion.name,
      customer: b.user?.full_name ?? b.customer_name ?? '',
      phone: b.user?.phone ?? b.customer_phone,
      status: b.status,
      price: b.total_price == null ? 0 : Number(b.total_price),
      createdAt: b.createdAt,
    }));
  }

  async buildExcel(
    rows: BookingRow[],
    period: ReportPeriod,
    t: Translate,
  ): Promise<{ buffer: Buffer; filename: string; rangeText: string }> {
    const range = resolveRange(period);
    const k = (key: string): string => t(`owner_booking.report.xls.${key}`);

    const L: Record<string, string> = {};
    for (const key of XLS_LABEL_KEYS) L[key] = k(key);

    const statusName: Record<string, string> = {};
    for (const s of Object.values(Booking_status)) {
      statusName[s] = t(`owner_booking.report.status.${s}`);
    }

    const fmt = (d: Date): string =>
      `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
    const now = new Date(Date.now() + 5 * 3_600_000); // UTC+5
    const rangeText = `${fmt(range.from)} — ${fmt(new Date(range.to.getTime() - 86_400_000))}`;
    const periodName = t(`owner_booking.report.period.${period}`);

    const buffer = await buildBookingsXlsx({
      rows,
      L,
      statusName,
      periodName,
      rangeText,
      generatedAt: `${fmt(now)} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}`,
      monthly: period === 'year',
    });

    const safe = (s: string): string =>
      s.trim().replace(/[^\p{L}\p{N}-]+/gu, '_');
    const stamp = `${pad(now.getUTCDate())}-${pad(now.getUTCMonth() + 1)}-${now.getUTCFullYear()}`;

    return {
      buffer,
      filename: `${safe(k('file'))}_${safe(periodName)}_${stamp}.xlsx`,
      rangeText,
    };
  }
}
