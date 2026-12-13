import { Booking_status } from '@prisma/client';

/** Naqd bron: boshlanishidan shuncha soat oldingacha bekor qilinadi */
export const CASH_CANCEL_HOURS_BEFORE_START = 5;
/** Provayder qaytarishni to'lovdan keyin shuncha soat ichida qila oladi */
export const REFUND_PROVIDER_WINDOW_HOURS = 48;
/** Zaxira: provayder muddatiga yetmasdan tizim cheklaydi */
export const REFUND_SAFETY_BUFFER_HOURS = 1;
export const ONLINE_CANCEL_WINDOW_HOURS =
  REFUND_PROVIDER_WINDOW_HOURS - REFUND_SAFETY_BUFFER_HOURS; // 47
/** Online bronni boshlanishidan necha soat oldingacha bekor qilish mumkin (0 = boshlanguncha) */
export const ONLINE_CANCEL_MIN_HOURS_BEFORE_START = 0;

const H = 3_600_000;

export type CancelPolicy =
  | { allowed: true; kind: 'cash' | 'online'; deadline: Date }
  | {
      allowed: false;
      reason: 'status' | 'no_payment' | 'cash_too_late' | 'online_expired' | 'online_too_late';
      deadline?: Date;
    };

export function getCancelPolicy(i: {
  status: Booking_status;
  startAt: Date;
  paidAt?: Date | null;
  now?: Date;
}): CancelPolicy {
  const now = i.now ?? new Date();

  if (i.status === 'PENDING' || i.status === 'CONFIRMED') {
    const deadline = new Date(i.startAt.getTime() - CASH_CANCEL_HOURS_BEFORE_START * H);
    return now < deadline
      ? { allowed: true, kind: 'cash', deadline }
      : { allowed: false, reason: 'cash_too_late', deadline };
  }

  if (i.status === 'PAID') {
    if (!i.paidAt) return { allowed: false, reason: 'no_payment' };
    const windowEnd = new Date(i.paidAt.getTime() + ONLINE_CANCEL_WINDOW_HOURS * H);
    const startLimit = new Date(i.startAt.getTime() - ONLINE_CANCEL_MIN_HOURS_BEFORE_START * H);
    const deadline = windowEnd < startLimit ? windowEnd : startLimit;
    if (now < deadline) return { allowed: true, kind: 'online', deadline };
    return {
      allowed: false,
      reason: windowEnd <= startLimit ? 'online_expired' : 'online_too_late',
      deadline,
    };
  }

  return { allowed: false, reason: 'status' };
}