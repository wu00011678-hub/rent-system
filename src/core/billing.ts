export const DEFAULT_ELECTRIC_RATE = 5;

export type UsageResult = { ok: true; units: number } | { ok: false; reason: 'curr_less_than_prev' };

export function usage(prev: number, curr: number): UsageResult {
  return curr < prev ? { ok: false, reason: 'curr_less_than_prev' } : { ok: true, units: curr - prev };
}

export function calcElectricity(prev: number, curr: number, rate = DEFAULT_ELECTRIC_RATE) {
  const u = usage(prev, curr);
  if (!u.ok) return u;
  return { ok: true as const, kwh: u.units, fee: Math.round(u.units * rate) };
}

export interface BillInput {
  rent: number; prevReading?: number | null; currReading?: number | null;
  rate?: number; carryOver?: number; adjustment?: number; waterFee?: number;
  deposit?: number;              // 入住首期押金
  isShop?: boolean;
}
export interface BillResult {
  kwh: number; electricity: number; carryOver: number; adjustment: number;
  waterFee: number; total: number; complete: boolean;
}

/**
 * 應繳 = 租金 + 電費 + 前期結轉（正=補收、負=折抵）+ 手動調整 + 水費（＋入住首期押金）。
 * 店面無電費；套房未有度數時 complete=false（帳單維持 draft）。
 */
export function calcBill(i: BillInput): BillResult {
  const carryOver = i.carryOver ?? 0, adjustment = i.adjustment ?? 0, waterFee = i.waterFee ?? 0;
  let kwh = 0, electricity = 0, complete = true;
  if (!i.isShop) {
    if (i.prevReading == null || i.currReading == null) complete = false;
    else {
      const e = calcElectricity(i.prevReading, i.currReading, i.rate);
      if (!e.ok) complete = false; else { kwh = e.kwh; electricity = e.fee; }
    }
  }
  return { kwh, electricity, carryOver, adjustment, waterFee, total: i.rent + electricity + carryOver + adjustment + waterFee + (i.deposit ?? 0), complete };
}

/** 店面水費：(本期 − 上期) × 單價。 */
export function calcWaterFee(prev: number, curr: number, rate: number): number {
  if (curr < prev) throw new Error('本期水表度數小於上期');
  return Math.round((curr - prev) * rate);
}

/** 核對收款後，差額帶入下月：正=短繳補收、負=多匯折抵。 */
export function carryOverFromPayment(total: number, paid: number): number { return total - paid; }

/** 用電量超過歷史平均 2 倍（至少 3 筆歷史）標示異常。 */
export function isAbnormalUsage(kwh: number, history: number[], factor = 2): boolean {
  if (history.length < 3) return false;
  const avg = history.reduce((a, b) => a + b, 0) / history.length;
  return avg > 0 && kwh > avg * factor;
}
