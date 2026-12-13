export const PENALTY_POLICY = {
  /** false bo'lsa: jarima yo'q va majburiy online yo'q (faqat test uchun) */
  ENABLED: process.env.PENALTY_ENABLED !== 'false',
  /** Faqat shu oy ichidagi NOSHOW lar hisobga olinadi (12 qilsangiz, 1 yil bo'ladi) */
  WINDOW_MONTHS: 3,
  /** Jarimasiz ogohlantirish: birinchi NOSHOW uchun jarima yo'q */
  FREE_NOSHOWS: 1,
  /** Har bir keyingi NOSHOW uchun jarima qadami (so'm) */
  STEP: 20_000,
  /** Jarima mutlaq yuqori chegarasi (so'm) */
  MAX_ABSOLUTE: 100_000,
  /** Jarima bron narxining necha foizidan oshmasligi kerak */
  MAX_PERCENT_OF_BASE: 0.5,
  /** Shu sondan boshlab faqat online to'lov */
  FORCE_ONLINE_FROM: 2,
  /** Jarima yaxlitlanadigan qadam */
  ROUND_TO: 1_000,
} as const;

export interface PenaltyResult {
  penalty: number;
  raw: number; // chegarasiz hisoblangan jarima
  capped: boolean; // chegara qo'llandimi
  forceOnline: boolean;
}

export function computePenalty(
  noshowCount: number,
  basePrice: number,
): PenaltyResult {
  const p = PENALTY_POLICY;
  if (!p.ENABLED) {
    return { penalty: 0, raw: 0, capped: false, forceOnline: false };
  }
  const n = Math.max(0, Math.floor(noshowCount));
  const chargeable = Math.max(0, n - p.FREE_NOSHOWS);
  const raw = chargeable * p.STEP;

  const cap = Math.min(
    p.MAX_ABSOLUTE,
    Math.floor(Math.max(0, basePrice) * p.MAX_PERCENT_OF_BASE),
  );
  const limited = Math.min(raw, cap);
  const penalty = Math.floor(limited / p.ROUND_TO) * p.ROUND_TO;

  return {
    penalty,
    raw,
    capped: raw > penalty,
    forceOnline: n >= p.FORCE_ONLINE_FROM,
  };
}
