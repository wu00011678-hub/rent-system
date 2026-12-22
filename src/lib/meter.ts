import type { SupabaseClient } from '@supabase/supabase-js';

export interface ReadingPoint { period: string; reading: number; source: 'bill' | 'meter' }

/**
 * 某月份之前最新的電表度數（＝該月的「上期度數」）。
 * 來源：帳單的本期度數、或電表紀錄（租客上傳、管理員輸入的基準度數），取月份最新者；
 * 同月份以電表紀錄為準（管理員更正優先）。
 */
export async function latestReadingBefore(db: SupabaseClient, unitId: string, period: string): Promise<ReadingPoint | null> {
  const [{ data: bill }, { data: m }] = await Promise.all([
    db.from('bills').select('period, curr_reading').eq('unit_id', unitId).lt('period', period)
      .not('curr_reading', 'is', null).order('period', { ascending: false }).limit(1).maybeSingle(),
    db.from('meter_readings').select('period, reading').eq('unit_id', unitId).eq('meter_type', 'electric')
      .lt('period', period).order('period', { ascending: false }).order('submitted_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  return pickLatest(
    bill ? { period: bill.period, reading: Number(bill.curr_reading), source: 'bill' } : null,
    m ? { period: m.period, reading: Number(m.reading), source: 'meter' } : null,
  );
}

export function pickLatest(a: ReadingPoint | null, b: ReadingPoint | null): ReadingPoint | null {
  if (!a) return b;
  if (!b) return a;
  if (a.period !== b.period) return a.period > b.period ? a : b;
  return a.source === 'meter' ? a : b;
}

export async function previousReading(db: SupabaseClient, unitId: string, period: string): Promise<number | null> {
  return (await latestReadingBefore(db, unitId, period))?.reading ?? null;
}

/** 批次版：給後台總表用，一次查全部房間。 */
export function latestByUnit(
  bills: { unit_id: string; period: string; curr_reading: number | null }[],
  meters: { unit_id: string; period: string; reading: number; submitted_at: string }[],
  beforePeriod: string,
): Map<string, ReadingPoint> {
  const out = new Map<string, ReadingPoint>();
  for (const b of bills) {
    if (b.curr_reading == null || b.period >= beforePeriod) continue;
    out.set(b.unit_id, pickLatest(out.get(b.unit_id) ?? null, { period: b.period, reading: Number(b.curr_reading), source: 'bill' })!);
  }
  const sorted = [...meters].sort((x, y) => x.submitted_at.localeCompare(y.submitted_at)); // 同月份以最後輸入為準
  for (const m of sorted) {
    if (m.period >= beforePeriod) continue;
    const cur = out.get(m.unit_id) ?? null;
    const cand: ReadingPoint = { period: m.period, reading: Number(m.reading), source: 'meter' };
    out.set(m.unit_id, cur && cur.period > m.period ? cur : cand);
  }
  return out;
}

/** 上一個月份（YYYY-MM）。 */
export function prevPeriodOf(period: string): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
}

/**
 * 可用來計算本月電費的上期度數：必須是上個月的度數。
 * 若只有更早的度數（例如缺 11 月），回傳 null，帳單維持 draft 待管理員補登，避免多算電費。
 */
export async function usablePreviousReading(db: SupabaseClient, unitId: string, period: string): Promise<{ usable: number | null; latest: ReadingPoint | null }> {
  const latest = await latestReadingBefore(db, unitId, period);
  return { usable: latest && latest.period === prevPeriodOf(period) ? latest.reading : null, latest };
}

/**
 * 一間房每個月份的電表度數（給退租結算用）：帳單本期度數與電表紀錄合併，
 * 同月份以電表紀錄中最後登錄的為準（管理員更正、退租或入住度數）。
 */
export async function readingByPeriod(db: SupabaseClient, unitId: string): Promise<{ period: string; reading: number }[]> {
  const [{ data: bills }, { data: meters }] = await Promise.all([
    db.from('bills').select('period, curr_reading').eq('unit_id', unitId).not('curr_reading', 'is', null),
    db.from('meter_readings').select('period, reading, submitted_at').eq('unit_id', unitId).eq('meter_type', 'electric').order('submitted_at'),
  ]);
  const out = new Map<string, number>();
  for (const b of bills ?? []) out.set(b.period, Number(b.curr_reading));
  for (const m of meters ?? []) out.set(m.period, Number(m.reading)); // 依時間排序，最後一筆勝出
  return [...out].map(([period, reading]) => ({ period, reading }));
}

export interface UnpaidBlank { period: string; partial: boolean }

/**
 * 電表頁的「度數空白・未繳」標註：度數空白的月份，若該月帳單也還沒收款就列出。
 * 以帳單實際狀態為準：已繳清、已回報匯款（待核對）不標；空房由呼叫端排除。
 * 入住當月不需要抄表，且更早的月份屬於前一位租客，所以遇到入住帳單就不再往前看。
 * @param periods 要檢查的月份，由新到舊；結果由舊到新。
 */
export function unpaidBlanks(
  bills: { period: string; kind: string; status: string }[],
  periods: string[],
  hasReading: (period: string) => boolean,
): UnpaidBlank[] {
  const out: UnpaidBlank[] = [];
  for (const period of periods) {
    const own = bills.filter((b) => b.period === period);
    if (own.some((b) => b.kind === 'move_in')) break;
    const bill = own.find((b) => b.kind === 'regular');
    if (!bill || hasReading(period)) continue;
    if (['draft', 'issued', 'partial'].includes(bill.status)) out.unshift({ period, partial: bill.status === 'partial' });
  }
  return out;
}
