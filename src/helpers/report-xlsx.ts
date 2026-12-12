import * as ExcelJS from 'exceljs';
import { Row, TZ, localKey } from './owner.reports';

const BLUE = 'FF1F4E78';
const LIGHT = 'FFDDEBF7';
const RED = 'FFFDE9E7';
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
};
const NUM = '#,##0';

export interface XlsxInput {
  rows: Row[];
  L: Record<string, string>; // i18n yorliqlari
  periodName: string;
  rangeText: string;
  generatedAt: string;
  monthly: boolean;
}

const sumOf = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);

function styleHeader(row: ExcelJS.Row) {
  row.height = 22;
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = BORDER;
  });
}

/** Sarlavhali jadval va oxirida "Jami" qatori. Keyingi bo'sh qator raqamini qaytaradi. */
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

  const fill = (c: ExcelJS.Cell, i: number) => {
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

export async function buildReportXlsx(inp: XlsxInput): Promise<Buffer> {
  const { rows, L } = inp;
  const live = rows.filter((r) => !r.refunded);
  const refunded = rows.filter((r) => r.refunded);
  const revenue = sumOf(live, (r) => r.price);
  const hasNet = live.length > 0 && live.every((r) => r.ownerAmount !== null);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'StadionBron';
  wb.created = new Date();

  // ───────── 1-varaq: xulosa ─────────
  const ws = wb.addWorksheet(L.sheetSummary, { views: [{ showGridLines: false }] });
  ws.columns = [{ width: 30 }, { width: 16 }, { width: 20 }, { width: 14 }];
  ws.mergeCells('A1:D1');
  ws.getCell('A1').value = L.title;
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: BLUE } };
  ws.getRow(1).height = 26;
  ws.getCell('A2').value = `${L.period}: ${inp.periodName} (${inp.rangeText})`;
  ws.getCell('A2').font = { bold: true };
  ws.getCell('A3').value = `${L.generated}: ${inp.generatedAt}`;
  ws.getCell('A3').font = { color: { argb: 'FF7F7F7F' } };

  const metrics: (string | number)[][] = [
    [L.mRevenue, revenue],
    [L.mCount, live.length],
    [L.mAvg, live.length ? Math.round(revenue / live.length) : 0],
    [L.mRefCount, refunded.length],
    [L.mRefSum, sumOf(refunded, (r) => r.refundedSum)],
    [L.mKept, sumOf(refunded, (r) => Math.max(0, r.price - r.refundedSum))],
  ];
  if (hasNet) metrics.splice(1, 0, [L.mNet, sumOf(live, (r) => r.ownerAmount ?? 0)]);
  let next = table(ws, 5, L.sSummary, [L.metric, L.value], metrics, [1]);

  const group = (key: (r: Row) => string) => {
    const m = new Map<string, { c: number; s: number }>();
    for (const r of live) {
      const k = key(r);
      const v = m.get(k) ?? { c: 0, s: 0 };
      v.c++;
      v.s += r.price;
      m.set(k, v);
    }
    return [...m.entries()].sort((a, b) => b[1].s - a[1].s);
  };
  const asRows = (g: ReturnType<typeof group>) =>
    g.map(([k, v]) => [k, v.c, v.s, revenue ? v.s / revenue : 0] as (string | number)[]);
  const totalRow = (): (string | number)[] => [L.total, live.length, revenue, 1];

  if (live.length) {
    next = table(ws, next, L.sStadium, [L.stadium, L.count, L.amount, L.share],
      asRows(group((r) => r.stadion)), [1, 2], totalRow(), [3]);
    next = table(ws, next, L.sMethod, [L.method, L.count, L.amount, L.share],
      asRows(group((r) => r.method)), [1, 2], totalRow(), [3]);

    const byD = new Map<string, { c: number; s: number }>();
    for (const r of live) {
      const k = localKey(r.paidAt, inp.monthly);
      const v = byD.get(k) ?? { c: 0, s: 0 };
      v.c++;
      v.s += r.price;
      byD.set(k, v);
    }
    const fmt = (k: string) =>
      inp.monthly
        ? `${k.slice(5)}.${k.slice(0, 4)}`
        : `${k.slice(8)}.${k.slice(5, 7)}.${k.slice(0, 4)}`;
    table(ws, next, L.sDay, [L.date, L.count, L.amount],
      [...byD.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [fmt(k), v.c, v.s]),
      [1, 2], [L.total, live.length, revenue]);
  }
  ws.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // ───────── 2-varaq: to'lovlar ─────────
  const wp = wb.addWorksheet(L.sheetPayments);
  const cols = [
    { h: L.no, w: 5 }, { h: L.date, w: 13 }, { h: L.time, w: 13 }, { h: L.stadium, w: 24 },
    { h: L.customer, w: 24 }, { h: L.amount, w: 15 }, { h: L.net, w: 15 }, { h: L.method, w: 12 },
    { h: L.paidAt, w: 18 }, { h: L.status, w: 14 }, { h: L.paymentId, w: 22 },
  ];
  wp.columns = cols.map((c) => ({ width: c.w }));
  const head = wp.getRow(1);
  cols.forEach((c, i) => (head.getCell(i + 1).value = c.h));
  styleHeader(head);
  wp.views = [{ state: 'frozen', ySplit: 1 }];
  wp.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + cols.length)}1` };

  const sorted = [...rows].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
  sorted.forEach((x, i) => {
    const row = wp.getRow(i + 2);
    const bookingDay = new Date(`${x.date.toISOString().slice(0, 10)}T00:00:00Z`);
    const vals: (string | number | Date | null)[] = [
      i + 1, bookingDay, `${x.start}–${x.end}`, x.stadion, x.userName, x.price,
      x.ownerAmount, x.method, new Date(x.paidAt.getTime() + TZ),
      x.refunded ? L.refunded : L.paid, x.paymentId ?? '',
    ];
    vals.forEach((v, c) => {
      const cell = row.getCell(c + 1);
      cell.value = v;
      cell.border = BORDER;
      if (x.refunded) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: RED } };
    });
    row.getCell(2).numFmt = 'dd.mm.yyyy';
    row.getCell(9).numFmt = 'dd.mm.yyyy hh:mm';
    row.getCell(6).numFmt = NUM;
    row.getCell(7).numFmt = NUM;
    row.getCell(1).alignment = { horizontal: 'center' };
    for (const c of [3, 8, 9, 10]) row.getCell(c).alignment = { horizontal: 'center' };
  });

  // jami: faqat to'langanlar (qaytarilganlar hisobga olinmaydi)
  const last = sorted.length + 1;
  const paid = L.paid.replace(/"/g, '""');
  const tot = wp.getRow(last + 1);
  tot.getCell(5).value = L.total;
  tot.getCell(6).value = { formula: `SUMIF(J2:J${last},"${paid}",F2:F${last})`, result: revenue };
  if (hasNet) {
    tot.getCell(7).value = {
      formula: `SUMIF(J2:J${last},"${paid}",G2:G${last})`,
      result: sumOf(live, (r) => r.ownerAmount ?? 0),
    };
  }
  for (let c = 1; c <= cols.length; c++) {
    const cell = tot.getCell(c);
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } };
    cell.border = BORDER;
  }
  tot.getCell(6).numFmt = NUM;
  tot.getCell(7).numFmt = NUM;
  wp.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  return Buffer.from(await wb.xlsx.writeBuffer());
}