/**
 * 延後繳與經常遲繳（純函式）。兩者都是內部標註，不可出現在租客看得到的頁面或訊息。
 * - 延後繳：帳單上有約定日期（deferred_until）而且還沒繳清。約定日前不催繳。
 * - 遲繳一次：超過繳費日 5 天（繳費日 10 日＝超過 15 日）才匯款，或到現在還沒匯。
 * - 經常遲繳：近 6 個月（含本月）遲繳 3 次以上。
 */
export const LATE_GRACE_DAYS = 5;
export const LATE_WINDOW_MONTHS = 6;
export const LATE_MIN_COUNT = 3;
/** 系統上線月份：之前照舊方式收款，沒有可靠的匯款日期，不計入。 */
export const LATE_FROM_PERIOD = '2027-01';
/** 約定日期最多可以往後幾天（避免打錯年份）。 */
export const MAX_DEFER_DAYS = 92;

const UNPAID = ['draft', 'issued', 'partial'];

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
export function shiftPeriod(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
/** "2027-01-05" → "1/5" */
export const monthDay = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** waiting＝還沒到約定日；due＝約定日當天或已過、還沒繳；null＝沒有約定或已繳／已回報。 */
export function deferralState(b: { status: string; deferred_until?: string | null }, today: string): 'waiting' | 'due' | null {
  if (!b.deferred_until || !UNPAID.includes(b.status)) return null;
  return b.deferred_until > today ? 'waiting' : 'due';
}

/** 檢查約定日期；可用時回傳 null，否則回傳要顯示的錯誤。 */
export function checkDeferDate(date: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || addDays(date, 0) !== date) return '日期格式不正確';
  if (date <= today) return '約定日期要在今天之後';
  if (date > addDays(today, MAX_DEFER_DAYS)) return '約定日期最多只能往後三個月';
  return null;
}

export interface LateBill {
  id: string; unit_id: string; period: string; kind: string; status: string;
  due_date?: string | null; reminders_paused: boolean; deferred_until?: string | null;
}

/**
 * 每間房近 6 個月遲繳的月份（由舊到新）。
 * @param lastPaidOn 每張帳單租客最後一次回報匯款的日期（證明被退回後重傳，以重傳日為準）
 * @param turnover 房間最近一次換租客的月份；該月及更早屬於前一位租客，不計入
 */
export function lateMonths(i: { today: string; bills: LateBill[]; lastPaidOn: Map<string, string>; turnover?: Map<string, string> }): Map<string, string[]> {
  const period = i.today.slice(0, 7);
  const window = shiftPeriod(period, 1 - LATE_WINDOW_MONTHS);
  const from = window > LATE_FROM_PERIOD ? window : LATE_FROM_PERIOD;
  const out = new Map<string, string[]>();
  for (const b of i.bills) {
    if (b.kind !== 'regular' || b.period < from || b.period > period) continue;
    if (b.period <= (i.turnover?.get(b.unit_id) ?? '')) continue;
    const cutoff = addDays(b.due_date ?? `${b.period}-10`, LATE_GRACE_DAYS);
    const paidOn = i.lastPaidOn.get(b.id);
    const late = UNPAID.includes(b.status) ? !b.reminders_paused && i.today > cutoff
      : paidOn ? paidOn > cutoff
      : !!b.deferred_until && b.deferred_until > cutoff; // 現金或沒上傳證明：只有事先約好延後的才確定是遲繳
    if (late) out.set(b.unit_id, [...(out.get(b.unit_id) ?? []), b.period]);
  }
  for (const xs of out.values()) xs.sort();
  return out;
}

export function frequentLate(months: Map<string, string[]>): Map<string, string[]> {
  return new Map([...months].filter(([, xs]) => xs.length >= LATE_MIN_COUNT));
}
