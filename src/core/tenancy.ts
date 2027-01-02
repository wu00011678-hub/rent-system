/**
 * 入住按日計租與退租押金結算（規格 4.9；Carl 2026-12-15 確認）。純函式，前後端共用。
 *
 * - 一天租金依「當月實際天數」計算：月租 × 天數 ÷ 當月天數，四捨五入到元。
 * - 入住當天算第一天：入住月份住的天數 ＝ 當月天數 − 入住日 ＋ 1。
 * - 退租當天算最後一天：退租月份住的天數 ＝ 退租日。
 * - 退租時電費以退租當天的度數計算，和其他扣款一起從押金扣除，餘額當場退還。
 */

export function daysInMonth(iso: string): number {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const day = (iso: string) => Number(iso.slice(8, 10));
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${day(iso)}`;

export function proratedRent(rent: number, days: number, dim: number): number {
  return Math.round((rent * days) / dim);
}

// ───────────── 入住 ─────────────

export interface MoveInInput { moveInDate: string; rent: number; depositMonths: number; deposit?: number | null }
export interface MoveInBill {
  period: string; days: number; daysInMonth: number; rent: number; deposit: number; total: number;
  /** 例：12/10–12/31 共 22 天 */
  note: string;
}

export function moveInBill(i: MoveInInput): MoveInBill {
  const dim = daysInMonth(i.moveInDate);
  const days = dim - day(i.moveInDate) + 1;
  const rent = days === dim ? i.rent : proratedRent(i.rent, days, dim);
  const deposit = i.deposit ?? i.rent * i.depositMonths;
  const end = `${i.moveInDate.slice(0, 8)}${String(dim).padStart(2, '0')}`;
  return { period: i.moveInDate.slice(0, 7), days, daysInMonth: dim, rent, deposit, total: rent + deposit, note: `${md(i.moveInDate)}–${md(end)} 共 ${days} 天` };
}

// ───────────── 退租 ─────────────

/** 每個月份一筆度數（已依「同月以最後登錄為準」整理好），取退租月份（含）以前最新的一筆。 */
export function pickReading(history: { period: string; reading: number }[], period: string): number | null {
  let best: { period: string; reading: number } | null = null;
  for (const h of history) if (h.period <= period && (!best || h.period > best.period)) best = h;
  return best?.reading ?? null;
}

export interface SettlementBill { period: string; rent: number; total: number; paid_amount: number; status: string; carry_over: number }

export interface MoveOutInput {
  moveOutDate: string;
  rent: number;                     // 合約月租
  cotenantFee?: number;             // 共同承租人加價（按日租金計入；違約扣款不計）
  deposit: number;                  // 押金
  isShop?: boolean;
  /** 已登錄的最後電表度數（上期）。null＝沒有資料，電費要人工處理。 */
  lastReading: number | null;
  finalReading: number | null;      // 退租當天度數
  rate: number;
  /** 這間房的帳單（一般帳單，不含已結算的），用來算退租月份已繳多少與之前欠款。 */
  bills: SettlementBill[];
  penaltyMonths?: number;           // 違約扣押金月數 0／1／2（規格 4.9）
  otherDeduction?: number;          // 清潔、損壞等
  otherNote?: string;
  /** 管理員更正：退租月份實際已繳（含線下收款）。null＝用系統紀錄。 */
  monthPaidOverride?: number | null;
  /** 管理員更正：之前未繳的實際金額（線下已收的不算）。null＝用系統計算。 */
  unpaidBeforeOverride?: number | null;
}

export interface MoveOutLine { label: string; amount: number }   // 正＝退給租客、負＝從押金扣
export interface MoveOutResult {
  period: string; days: number; daysInMonth: number;
  rentDue: number;                  // 退租月份按日租金
  monthOther: number;               // 退租月份帳單中租金以外的項目（上月電費、結轉等）
  monthPaid: number;                // 退租月份已繳
  kwh: number | null; electricity: number;
  unpaidBefore: number; unpaidPeriods: string[];
  penalty: number; other: number;
  lines: MoveOutLine[];
  refund: number;                   // 負數＝租客要補繳
  warnings: string[];
}

const nextPeriod = (p: string) => { const y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7)); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };

export function settleMoveOut(i: MoveOutInput): MoveOutResult {
  const period = i.moveOutDate.slice(0, 7), dim = daysInMonth(i.moveOutDate), days = day(i.moveOutDate);
  const warnings: string[] = [];
  const monthly = i.rent + (i.cotenantFee ?? 0);
  const rentDue = days === dim ? monthly : proratedRent(monthly, days, dim);

  const month = i.bills.find((b) => b.period === period);
  const monthOther = month ? month.total - month.rent : 0;
  const monthPaid = i.monthPaidOverride ?? (month ? month.paid_amount : 0);

  // 之前欠款：退租月份以前、還沒繳清的帳單。部分繳納的差額若已帶入下一期帳單（前期結轉），就不重複計算。
  const byPeriod = new Map(i.bills.map((b) => [b.period, b]));
  let unpaidBefore = 0; const unpaidPeriods: string[] = [];
  for (const b of i.bills.filter((x) => x.period < period).sort((a, z) => a.period.localeCompare(z.period))) {
    if (b.status === 'paid') continue;
    const owed = b.total - b.paid_amount;
    if (owed <= 0) continue;
    if (b.status === 'partial' && (byPeriod.get(nextPeriod(b.period))?.carry_over ?? 0) !== 0) continue;
    unpaidBefore += owed; unpaidPeriods.push(b.period);
  }
  if (i.unpaidBeforeOverride != null) unpaidBefore = i.unpaidBeforeOverride;

  let kwh: number | null = null, electricity = 0;
  if (!i.isShop) {
    if (i.finalReading == null) warnings.push('沒有填退租電表度數，電費未計算');
    else if (i.lastReading == null) warnings.push('找不到上期電表度數，電費未計算，請手動列入其他扣款');
    else if (i.finalReading < i.lastReading) warnings.push(`退租度數（${i.finalReading}）小於上期度數（${i.lastReading}），請確認`);
    else { kwh = i.finalReading - i.lastReading; electricity = Math.round(kwh * i.rate); }
  }

  const penalty = (i.penaltyMonths ?? 0) * i.rent;
  const other = i.otherDeduction ?? 0;

  const lines: MoveOutLine[] = [{ label: '押金', amount: i.deposit }];
  const rentLabel = `${Number(period.slice(5))} 月租金（住 ${days} 天，${monthly.toLocaleString('zh-TW')} × ${days} ÷ ${dim}）`;
  lines.push({ label: rentLabel, amount: -rentDue });
  if (monthOther) lines.push({ label: `${Number(period.slice(5))} 月帳單其他項目（上月電費、前期結轉等）`, amount: -monthOther });
  if (monthPaid) lines.push({ label: `${Number(period.slice(5))} 月已繳`, amount: monthPaid });
  if (!i.isShop) lines.push({ label: kwh != null ? `退租電費（${i.finalReading} − ${i.lastReading} ＝ ${kwh} 度 × ${i.rate}）` : '退租電費（未計算）', amount: -electricity });
  if (unpaidBefore) lines.push({ label: unpaidPeriods.length ? `之前未繳（${unpaidPeriods.map((p) => `${Number(p.slice(5))} 月`).join('、')}）` : '之前未繳', amount: -unpaidBefore });
  if (penalty) lines.push({ label: `違約扣押金 ${i.penaltyMonths} 個月`, amount: -penalty });
  if (other) lines.push({ label: `其他扣款${i.otherNote ? `（${i.otherNote}）` : ''}`, amount: -other });

  const refund = lines.reduce((s, l) => s + l.amount, 0);
  return { period, days, daysInMonth: dim, rentDue, monthOther, monthPaid, kwh, electricity, unpaidBefore, unpaidPeriods, penalty, other, lines, refund, warnings };
}

/** 退租結算 LINE 文字（傳給租客留存）。 */
export function moveOutText(label: string, moveOutDate: string, r: MoveOutResult): string {
  const fmt = (n: number) => `${n < 0 ? '−' : '＋'}${Math.abs(n).toLocaleString('zh-TW')}`;
  const [y, m, d] = moveOutDate.split('-');
  const out = [`【${label}】退租押金結算`, `退租日：${Number(y) - 1911}/${m}/${d}`, ''];
  out.push(`押金 ${r.lines[0]!.amount.toLocaleString('zh-TW')}`);
  for (const l of r.lines.slice(1)) out.push(`${l.label} ${fmt(l.amount)}`);
  out.push('', r.refund >= 0 ? `應退押金：${r.refund.toLocaleString('zh-TW')} 元` : `押金不足，尚需補繳：${(-r.refund).toLocaleString('zh-TW')} 元`);
  out.push('', '感謝您的租用，祝一切順利！');
  return out.join('\n');
}
