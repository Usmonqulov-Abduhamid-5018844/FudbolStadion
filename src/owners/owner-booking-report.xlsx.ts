import { Booking_status } from '@prisma/client';
import * as ExcelJS from 'exceljs';

const BLUE = 'FF1F4E78';
const LIGHT = 'FFDDEBF7';
const GREEN = 'FFE2F0D9';
const YELLOW = 'FFFFF2CC';
const RED = 'FFFDE9E7';
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
};
const NUM = '#,##0';

const ACTIVE: Booking_status[] = ['PENDING', 'CONFIRMED', 'PAID'];
const CANCELLED: Booking_status[] = ['CANCELED', 'NOSHOW', 'REFUNDED'];

export interface BookingRow {
  id: number;
  date: Date; // UTC 00:00
  start: string;
  end: string;
  stadion: string;
  customer: string;
  phone: string | null;
  status: Booking_status;
  price: number;
  createdAt: Date;
}

export interface BookingXlsxInput {
  rows: BookingRow[];
  L: Record<string, string>;
  statusName: Record<string, string>;
  periodName: string;
  rangeText: string;
  generatedAt: string;
  monthly: boolean;
}

export const XLS_LABEL_KEYS = [
  'title', 'period', 'generated', 'sheetSummary', 'sheetBookings',
  'sMetrics', 'sStatus', 'sStadium', 'sDay', 'sSlots', 'sCustomers',
  'metric', 'value', 'total', 'count', 'amount', 'share',
  'mTotal', 'mCompleted', 'mActive', 'mCancelled', 'mCancelRate',
  'mRevenue', 'mExpected', 'mAvg',
  'no', 'date', 'time', 'stadium', 'customer', 'phone', 'status',
  'price', 'created', 'noPhone',
] as const;

const sumOf = (rows: BookingRow[], f: (r: BookingRow) => number): number =>
  rows.reduce((s, r) => s + f(r), 0);

function styleHeader(row: ExcelJS.Row): void {
  row.height = 22;
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = BORDER;
  });
}

/** Sarlavhali jadval + "Jami" qatori. Keyingi bo'sh qator raqamini qaytaradi. */
function table(
  ws: ExcelJS.Worksheet,
  start: number,
  title: string,
  headers: string[],
  data: (string | number)[][],
  numCols: number[],
  total?: (string | number)[],
  pctCols: number[] = [],
): number {
  const t = ws.getRow(start);
  t.getCell(1).value = title;
  t.getCell(1).font = { bold: true, size: 12, color: { argb: BLUE } };
  const h = ws.getRow(start + 1);
  headers.forEach((v, i) => (h.getCell(i + 1).value = v));
  styleHeader(h);

  const fill = (c: ExcelJS.Cell, i: number): void => {
    c.border = BORDER;
    if (numCols.includes(i)) {
      c.numFmt = NUM;
      c.alignment = { horizontal: 'right' };
    }
    if (pctCols.includes(i)) {
      c.numFmt = '0.0%';
      c.alignment = { horizontal: 'right' };
    }
  };

  let r = start + 2;
  for (const line of data) {
    const row = ws.getRow(r++);
    line.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v;
      fill(c, i);
    });
  }
  if (total) {
    const row = ws.getRow(r++);
    total.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v;
      fill(c, i);
      c.font = { bold: true };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } };
    });
  }
  return r + 1;
}

export async function buildBookingsXlsx(inp: BookingXlsxInput): Promise<Buffer> {
  const { rows, L, statusName } = inp;

  const done = rows.filter((r) => r.status === 'COMPLETED');
  const active = rows.filter((r) => ACTIVE.includes(r.status));
  const cancelled = rows.filter((r) => CANCELLED.includes(r.status));
  const revenue = sumOf(done, (r) => r.price);
  const expected = sumOf(active, (r) => r.price);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'StadionBron';
  wb.created = new Date();

  // ───────── 1-varaq: xulosa ─────────
  const ws = wb.addWorksheet(L.sheetSummary, { views: [{ showGridLines: false }] });
  ws.columns = [{ width: 30 }, { width: 16 }, { width: 18 }, { width: 18 }, { width: 18 }];
  ws.mergeCells('A1:E1');
  ws.getCell('A1').value = L.title;
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: BLUE } };
  ws.getRow(1).height = 26;
  ws.getCell('A2').value = `${L.period}: ${inp.periodName} (${inp.rangeText})`;
  ws.getCell('A2').font = { bold: true };
  ws.getCell('A3').value = `${L.generated}: ${inp.generatedAt}`;
  ws.getCell('A3').font = { color: { argb: 'FF7F7F7F' } };

  // 1) Asosiy ko'rsatkichlar
  const cancelRate = rows.length ? cancelled.length / rows.length : 0;
  const metrics: (string | number)[][] = [
    [L.mTotal, rows.length],
    [L.mCompleted, done.length],
    [L.mActive, active.length],
    [L.mCancelled, cancelled.length],
    [L.mRevenue, revenue],
    [L.mExpected, expected],
    [L.mAvg, done.length ? Math.round(revenue / done.length) : 0],
  ];
  let next = table(ws, 5, L.sMetrics, [L.metric, L.value], metrics, [1]);
  // bekor qilish foizi alohida (foiz formatida)
  const rateRow = ws.getRow(next - 1);
  rateRow.getCell(1).value = L.mCancelRate;
  rateRow.getCell(2).value = cancelRate;
  rateRow.getCell(2).numFmt = '0.0%';
  rateRow.getCell(2).alignment = { horizontal: 'right' };
  rateRow.getCell(1).border = BORDER;
  rateRow.getCell(2).border = BORDER;
  next += 1;

  // 2) Holatlar bo'yicha
  const byStatus = new Map<Booking_status, { c: number; s: number }>();
  for (const r of rows) {
    const v = byStatus.get(r.status) ?? { c: 0, s: 0 };
    v.c++;
    v.s += r.price;
    byStatus.set(r.status, v);
  }
  next = table(
    ws,
    next,
    L.sStatus,
    [L.status, L.count, L.amount, L.share],
    [...byStatus.entries()]
      .sort((a, b) => b[1].c - a[1].c)
      .map(([s, v]) => [statusName[s] ?? s, v.c, v.s, v.c / rows.length]),
    [1, 2],
    [L.total, rows.length, sumOf(rows, (r) => r.price), 1],
    [3],
  );

  // 3) Stadionlar bo'yicha
  const byStadion = new Map<string, { c: number; d: number; x: number; s: number }>();
  for (const r of rows) {
    const v = byStadion.get(r.stadion) ?? { c: 0, d: 0, x: 0, s: 0 };
    v.c++;
    if (r.status === 'COMPLETED') {
      v.d++;
      v.s += r.price;
    }
    if (CANCELLED.includes(r.status)) v.x++;
    byStadion.set(r.stadion, v);
  }
  next = table(
    ws,
    next,
    L.sStadium,
    [L.stadium, L.count, L.mCompleted, L.mCancelled, L.mRevenue],
    [...byStadion.entries()]
      .sort((a, b) => b[1].s - a[1].s || b[1].c - a[1].c)
      .map(([n, v]) => [n, v.c, v.d, v.x, v.s]),
    [1, 2, 3, 4],
    [L.total, rows.length, done.length, cancelled.length, revenue],
  );

  // 4) Kunlar / oylar bo'yicha (bron sanasi bo'yicha)
  const byDay = new Map<string, { c: number; s: number }>();
  for (const r of rows) {
    const iso = r.date.toISOString();
    const key = inp.monthly ? iso.slice(0, 7) : iso.slice(0, 10);
    const v = byDay.get(key) ?? { c: 0, s: 0 };
    v.c++;
    if (r.status === 'COMPLETED') v.s += r.price;
    byDay.set(key, v);
  }
  const fmtKey = (k: string): string =>
    inp.monthly
      ? `${k.slice(5)}.${k.slice(0, 4)}`
      : `${k.slice(8)}.${k.slice(5, 7)}.${k.slice(0, 4)}`;
  next = table(
    ws,
    next,
    L.sDay,
    [L.date, L.count, L.mRevenue],
    [...byDay.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, v]) => [fmtKey(k), v.c, v.s]),
    [1, 2],
    [L.total, rows.length, revenue],
  );

  // 5) Eng band vaqtlar (bekor qilinmaganlar)
  const bySlot = new Map<string, number>();
  for (const r of rows.filter((x) => !CANCELLED.includes(x.status))) {
    const key = `${r.start}–${r.end}`;
    bySlot.set(key, (bySlot.get(key) ?? 0) + 1);
  }
  const slotRows = [...bySlot.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([k, v]) => [k, v] as (string | number)[]);
  if (slotRows.length) {
    next = table(ws, next, L.sSlots, [L.time, L.count], slotRows, [1]);
  }

  // 6) Eng faol mijozlar
  const byCustomer = new Map<
    string,
    { name: string; phone: string | null; c: number; s: number }
  >();
  for (const r of rows.filter((x) => !CANCELLED.includes(x.status))) {
    const key = r.phone ?? `name:${r.customer}`;
    const v = byCustomer.get(key) ?? { name: r.customer, phone: r.phone, c: 0, s: 0 };
    v.c++;
    if (r.status === 'COMPLETED') v.s += r.price;
    byCustomer.set(key, v);
  }
  const customerRows = [...byCustomer.values()]
    .sort((a, b) => b.c - a.c || b.s - a.s)
    .slice(0, 10)
    .map((v) => [v.name || '—', v.phone ?? L.noPhone, v.c, v.s] as (string | number)[]);
  if (customerRows.length) {
    table(ws, next, L.sCustomers, [L.customer, L.phone, L.count, L.mRevenue], customerRows, [2, 3]);
  }
  ws.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // ───────── 2-varaq: bronlar ro'yxati ─────────
  const wp = wb.addWorksheet(L.sheetBookings);
  const cols = [
    { h: L.no, w: 5 }, { h: L.date, w: 13 }, { h: L.time, w: 14 }, { h: L.stadium, w: 26 },
    { h: L.customer, w: 24 }, { h: L.phone, w: 18 }, { h: L.status, w: 16 },
    { h: L.price, w: 15 }, { h: L.created, w: 18 },
  ];
  wp.columns = cols.map((c) => ({ width: c.w }));
  const head = wp.getRow(1);
  cols.forEach((c, i) => (head.getCell(i + 1).value = c.h));
  styleHeader(head);
  wp.views = [{ state: 'frozen', ySplit: 1 }];
  wp.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + cols.length)}1` };

  rows.forEach((x, i) => {
    const row = wp.getRow(i + 2);
    const vals: (string | number | Date)[] = [
      i + 1,
      x.date,
      `${x.start}–${x.end}`,
      x.stadion,
      x.customer || '—',
      x.phone ?? L.noPhone,
      statusName[x.status] ?? x.status,
      x.price,
      new Date(x.createdAt.getTime() + 5 * 3_600_000), // UTC+5
    ];
    const bg =
      x.status === 'COMPLETED' ? GREEN : ACTIVE.includes(x.status) ? YELLOW : RED;
    vals.forEach((v, c) => {
      const cell = row.getCell(c + 1);
      cell.value = v;
      cell.border = BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    });
    row.getCell(2).numFmt = 'dd.mm.yyyy';
    row.getCell(8).numFmt = NUM;
    row.getCell(9).numFmt = 'dd.mm.yyyy hh:mm';
    for (const c of [1, 2, 3, 7, 9]) row.getCell(c).alignment = { horizontal: 'center' };
  });

  // Jami: faqat yakunlangan bronlar
  const last = rows.length + 1;
  const done_ = statusName.COMPLETED.replace(/"/g, '""');
  const tot = wp.getRow(last + 1);
  tot.getCell(5).value = `${L.total} (${statusName.COMPLETED})`;
  tot.getCell(8).value = {
    formula: `SUMIF(G2:G${last},"${done_}",H2:H${last})`,
    result: revenue,
  };
  for (let c = 1; c <= cols.length; c++) {
    const cell = tot.getCell(c);
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } };
    cell.border = BORDER;
  }
  tot.getCell(8).numFmt = NUM;
  wp.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  return Buffer.from(await wb.xlsx.writeBuffer());
}