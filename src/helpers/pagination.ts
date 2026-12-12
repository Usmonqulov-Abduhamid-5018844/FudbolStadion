import { InlineKeyboardButton } from 'telegraf/types';

export interface Page<T> {
  items: T[];
  page: number;
  totalPages: number;
  total: number;
}

/** Xotiradagi ro'yxatni sahifalaydi. Noto'g'ri sahifa raqami oxirgi/birinchi sahifaga tuzatiladi. */
export function paginate<T>(all: T[], page: number, size: number): Page<T> {
  const total = all.length;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  return {
    items: all.slice((current - 1) * size, current * size),
    page: current,
    totalPages,
    total,
  };
}

/** Sahifa tugmalari qatori. Bitta sahifa bo'lsa bo'sh qaytadi. */
export function pagerRow(
  page: number,
  totalPages: number,
  cb: (p: number) => string,
): InlineKeyboardButton[] {
  if (totalPages <= 1) return [];
  const noop = (text: string): InlineKeyboardButton => ({ text, callback_data: 'ignore' });
  const go = (text: string, p: number): InlineKeyboardButton => ({
    text,
    callback_data: cb(p),
  });
  const hasPrev = page > 1;
  const hasNext = page < totalPages;
  return [
    hasPrev ? go('⏮', 1) : noop('·'),
    hasPrev ? go('◀️', page - 1) : noop('·'),
    noop(`${page} / ${totalPages}`),
    hasNext ? go('▶️', page + 1) : noop('·'),
    hasNext ? go('⏭', totalPages) : noop('·'),
  ];
}