import { toZonedTime } from 'date-fns-tz';
import { APP_TZ } from 'src/helpers/dateFormat';

export type ReportPeriod = 'today' | 'week' | 'month' | 'year';
export const REPORT_PERIODS: readonly ReportPeriod[] = [
  'today',
  'week',
  'month',
  'year',
];

export type Translate = (
  key: string,
  args?: Record<string, string | number>,
) => string;

export interface ReportRange {
  period: ReportPeriod;
  from: Date; // inclusive
  to: Date; // exclusive
  prevFrom: Date;
  prevTo: Date;
}

export interface NamedCount {
  label: string;
  value: number;
}

export interface OwnerReport {
  range: ReportRange;
  totals: {
    total: number;
    completed: number;
    active: number;
    cancelled: number;
    cancelRate: number;
    revenue: number;
    pendingRevenue: number;
    avgCheck: number;
  };
  growth: { bookings: number | null; revenue: number | null };
  stadions: { id: number; name: string; count: number; revenue: number }[];
  topSlots: { time: string; count: number }[];
  customers: {
    unique: number;
    repeat: number;
    top: { phone: string | null; name: string | null; count: number }[];
  };
  chart: NamedCount[];
}

const DAY = 86_400_000;

/** Barcha sanalar UTC 00:00 ko'rinishida (sizning growthBooking dagi base kabi). */
export function resolveRange(
  period: ReportPeriod,
  now = new Date(),
): ReportRange {
  const z = toZonedTime(now, APP_TZ);
  const base = Date.UTC(z.getFullYear(), z.getMonth(), z.getDate());
  const to = base + DAY;

  let from: number;
  let prevFrom: number;
  let prevTo: number;

  switch (period) {
    case 'today':
      from = base;
      prevFrom = base - DAY;
      prevTo = base;
      break;
    case 'week':
      from = to - 7 * DAY;
      prevFrom = from - 7 * DAY;
      prevTo = from;
      break;
    case 'month':
      from = to - 30 * DAY;
      prevFrom = from - 30 * DAY;
      prevTo = from;
      break;
    case 'year':
      from = Date.UTC(z.getFullYear(), z.getMonth() - 11, 1);
      prevFrom = Date.UTC(z.getFullYear(), z.getMonth() - 23, 1);
      prevTo = from;
      break;
  }

  return {
    period,
    from: new Date(from),
    to: new Date(to),
    prevFrom: new Date(prevFrom),
    prevTo: new Date(prevTo),
  };
}
