import { Booking_status } from '@prisma/client';

export type Lang = 'uz' | 'ru' | 'en';

export interface ReportBooking {
  startAt: Date;
  total_price: unknown;
  status: Booking_status;
  stadion: { id: number | string; name: string };
}

export interface DailyReport {
  date: string;
  games: number;
  revenue: number;
  changePercent: number | null;
  averagePrice: number;
  cancelled: number;
  peakHour: number | null;
  noShow: number;
  peakCount: number;
  stadiums: { name: string; games: number; revenue: number }[];
  todayBookings: number;
  pending: number;
  newBookings: number;
}

export type DailyReportText = {
  title: string;
  message: string;
};

const TZ_OFFSET = 5 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export const getReportRanges = (now = Date.now()) => {
  const local = now + TZ_OFFSET;
  const today = local - (local % DAY) - TZ_OFFSET;

  return {
    previous: new Date(today - 2 * DAY),
    yesterday: new Date(today - DAY),
    today: new Date(today),
    tomorrow: new Date(today + DAY),
  };
};

const ACTIVE_STATUSES: Booking_status[] = [
  Booking_status.CONFIRMED,
  Booking_status.PAID,
  Booking_status.COMPLETED,
];

const CANCELED_STATUSES: Booking_status[] = [
  Booking_status.CANCELED,
  Booking_status.REFUND_PENDING,
  Booking_status.REFUNDED,
];

const isActive = (b: ReportBooking) => ACTIVE_STATUSES.includes(b.status);

const sumPrice = (list: ReportBooking[]) =>
  list.reduce((sum, b) => sum + Number(b.total_price ?? 0), 0);

export const buildDailyReport = (
  bookings: ReportBooking[],
  ranges: ReturnType<typeof getReportRanges>,
  extra: { pending: number; newBookings: number },
): DailyReport => {
  const between = (from: Date, to: Date) =>
    bookings.filter((b) => b.startAt >= from && b.startAt < to);

  const yesterdayAll = between(ranges.yesterday, ranges.today);
  const played = yesterdayAll.filter(isActive);
  const revenue = sumPrice(played);
  const previousRevenue = sumPrice(
    between(ranges.previous, ranges.yesterday).filter(isActive),
  );

  const stadiums = new Map<number | string, DailyReport['stadiums'][number]>();
  const hours: number[] = new Array(24).fill(0);

  for (const b of played) {
    const item = stadiums.get(b.stadion.id) ?? {
      name: b.stadion.name,
      games: 0,
      revenue: 0,
    };
    item.games += 1;
    item.revenue += Number(b.total_price ?? 0);
    stadiums.set(b.stadion.id, item);

    hours[new Date(b.startAt.getTime() + TZ_OFFSET).getUTCHours()] += 1;
  }

  const peakCount = Math.max(...hours);

  return {
    date: new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Asia/Tashkent',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(ranges.yesterday),
    games: played.length,
    revenue,
    changePercent: previousRevenue
      ? Math.round(((revenue - previousRevenue) / previousRevenue) * 100)
      : null,
    averagePrice: played.length ? Math.round(revenue / played.length) : 0,

    cancelled: yesterdayAll.filter((b) =>
      yesterdayAll.filter((b) => CANCELED_STATUSES.includes(b.status)),
    ).length,
    noShow: yesterdayAll.filter((b) => b.status === Booking_status.NOSHOW)
      .length,
    peakHour: peakCount ? hours.indexOf(peakCount) : null,
    peakCount,
    stadiums: [...stadiums.values()].sort((a, b) => b.revenue - a.revenue),
    todayBookings: between(ranges.today, ranges.tomorrow).filter(isActive)
      .length,
    ...extra,
  };
};

const TEXTS = {
  uz: {
    title: 'Kechagi hisobot',
    results: 'Kechagi natijalar',
    games: 'O‘yinlar',
    revenue: 'Bronlar summasi',
    change: 'Oldingi kunga nisbatan',
    average: 'O‘rtacha bron',
    cancelled: 'Bekor qilingan/rad etilgan',
    peak: 'Eng band vaqt',
    stadiums: 'Stadionlar bo‘yicha',
    today: 'Bugun',
    todayBookings: 'Tasdiqlangan bronlar',
    pending: 'Tasdiqingizni kutmoqda',
    newBookings: 'Kecha tushgan yangi bronlar',
    empty: 'Kecha o‘yin bo‘lmadi.',
    unit: 'ta',
    booking: 'ta bron',
    currency: 'so‘m',
    noShow: 'Kelmaganlar',
    noToday: 'Hozircha bron yo‘q.',
  },
  ru: {
    title: 'Отчёт за вчера',
    results: 'Итоги вчерашнего дня',
    games: 'Игры',
    revenue: 'Сумма бронирований',
    change: 'По сравнению с позавчера',
    average: 'Средняя бронь',
    cancelled: 'Отменено/отклонено',
    peak: 'Пиковое время',
    stadiums: 'По стадионам',
    today: 'Сегодня',
    todayBookings: 'Подтверждённые брони',
    pending: 'Ждут вашего подтверждения',
    newBookings: 'Новые брони за вчера',
    empty: 'Вчера игр не было.',
    unit: 'шт.',
    booking: 'бр.',
    currency: 'сум',
    noShow: 'Неявки',
    noToday: 'Пока броней нет.',
  },
  en: {
    title: 'Yesterday’s report',
    results: 'Yesterday’s results',
    games: 'Games',
    revenue: 'Booking total',
    change: 'Compared with the day before',
    average: 'Average booking',
    cancelled: 'Cancelled/rejected',
    peak: 'Peak time',
    stadiums: 'By stadium',
    today: 'Today',
    todayBookings: 'Confirmed bookings',
    pending: 'Awaiting your approval',
    newBookings: 'New bookings made yesterday',
    empty: 'No games were played yesterday.',
    unit: '',
    booking: 'bookings',
    currency: 'UZS',
    noShow: 'No-shows',
    noToday: 'No bookings yet.',
  },
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const renderDailyReport = (
  r: DailyReport,
  lang: Lang = 'uz',
): DailyReportText => {
  const t = TEXTS[lang];
  const money = (n: number) => `${n.toLocaleString('ru-RU')} ${t.currency}`;
  const count = (n: number) => `${n} ${t.unit}`.trim();
  const pad = (n: number) => String(n).padStart(2, '0');

  const lines = [`<b>${t.results}</b>`];

  if (r.games === 0) {
    lines.push(t.empty);
  } else {
    lines.push(
      `✅ ${t.games}: ${count(r.games)}`,
      `💰 ${t.revenue}: <b>${money(r.revenue)}</b>`,
    );

    if (r.changePercent !== null) {
      const icon = r.changePercent < 0 ? '📉' : '📈';
      const sign = r.changePercent > 0 ? '+' : '';
      lines.push(`${icon} ${t.change}: ${sign}${r.changePercent}%`);
    }

    lines.push(`🧾 ${t.average}: ${money(r.averagePrice)}`);
  }

  if (r.cancelled) lines.push(`❌ ${t.cancelled}: ${count(r.cancelled)}`);
  if (r.noShow) lines.push(`🚫 ${t.noShow}: ${count(r.noShow)}`);

  if (r.peakHour !== null) {
    lines.push(
      `⏰ ${t.peak}: ${pad(r.peakHour)}:00–${pad((r.peakHour + 1) % 24)}:00 (${r.peakCount} ${t.booking})`,
    );
  }

  if (r.stadiums.length) {
    lines.push('', `<b>${t.stadiums}</b>`);
    for (const s of r.stadiums.slice(0, 10)) {
      lines.push(
        `• ${escapeHtml(s.name)}: ${count(s.games)}, ${money(s.revenue)}`,
      );
    }
  }

  lines.push('', `<b>${t.today}</b>`);

  if (r.todayBookings) {
    lines.push(`📅 ${t.todayBookings}: ${count(r.todayBookings)}`);
  }
  if (r.pending) lines.push(`⏳ ${t.pending}: ${count(r.pending)}`);
  if (r.newBookings) lines.push(`🆕 ${t.newBookings}: ${count(r.newBookings)}`);

  if (!r.todayBookings && !r.pending && !r.newBookings) {
    lines.push(t.noToday);
  }

  return { title: `📊 ${t.title} — ${r.date}`, message: lines.join('\n') };
};
