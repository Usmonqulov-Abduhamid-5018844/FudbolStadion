export type Period = 'd' | 'w' | 'm' | 'q' | 'y';
export const TZ = 5 * 3600_000; // Toshkent: UTC+5
export const DAY = 86_400_000;

/** Davr chegaralari (Toshkent vaqti bilan) va taqqoslash uchun oldingi davr. */
export function periodRange(p: Period, now = new Date()) {
  const l = new Date(now.getTime() + TZ);
  const y = l.getUTCFullYear();
  const m = l.getUTCMonth();
  const d = l.getUTCDate();
  const at = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm, dd) - TZ);
  const monday = (l.getUTCDay() + 6) % 7;
  const starts: Record<Period, [Date, Date]> = {
    d: [at(y, m, d), at(y, m, d - 1)],
    w: [at(y, m, d - monday), at(y, m, d - monday - 7)],
    m: [at(y, m, 1), at(y, m - 1, 1)],
    q: [at(y, m - 2, 1), at(y, m - 5, 1)],
    y: [at(y, 0, 1), at(y - 1, 0, 1)],
  };
  const [from, prevFrom] = starts[p];
  const len = now.getTime() - from.getTime();
  const prevTo = new Date(Math.min(prevFrom.getTime() + len, from.getTime()));
  return { from, to: now, prevFrom, prevTo };
}

export const localKey = (d: Date, month = false) =>
  new Date(d.getTime() + TZ).toISOString().slice(0, month ? 7 : 10);

export function bar(v: number, max: number, w = 8): string {
  let f = max > 0 ? Math.round((v / max) * w) : 0;
  if (v > 0 && f === 0) f = 1;
  return '█'.repeat(f) + '░'.repeat(w - f);
}

export const padR = (s: string | number, n: number) => String(s).slice(0, n).padEnd(n, ' ');
export const padL = (s: string | number, n: number) => String(s).slice(-n).padStart(n, ' ');

/** Davrdagi barcha kun (yoki oy) kalitlari, savdo bo'lmaganlari ham. */
export function bucketKeys(from: Date, to: Date, monthly: boolean): string[] {
  const keys: string[] = [];
  if (monthly) {
    let [y, m] = localKey(from, true).split('-').map(Number);
    const [ey, em] = localKey(to, true).split('-').map(Number);
    while (y < ey || (y === ey && m <= em)) {
      keys.push(`${y}-${String(m).padStart(2, '0')}`);
      if (++m > 12) {
        m = 1;
        y++;
      }
    }
  } else {
    for (let ts = from.getTime(); ts <= to.getTime(); ts += DAY) {
      keys.push(localKey(new Date(ts)));
    }
  }
  return keys;
}
export interface Row {
  paidAt: Date;
  refunded: boolean;
  price: number;
  refundedSum: number;
  ownerAmount: number | null;
  method: string;
  stadionId: number;
  stadion: string;
  userId: number;
  userName: string;
  date: Date;
  start: string;
  end: string;
  paymentId: string | null;
}