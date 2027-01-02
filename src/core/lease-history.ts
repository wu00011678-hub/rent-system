/** 租客合約歷史：依開始日排序、標出第幾次續約、檢查前後合約有沒有接上。純函式，方便測試。 */
import { addDays } from './renewal';
import { daysBetween } from './dates';

export interface HistoryLease { id: string; start_date: string | null; end_date: string | null }

/** 和上一份合約的銜接：first＝第一份；ok＝剛好接上（上一份到期隔天開始）；gap＝中間空了幾天；overlap＝重疊幾天。 */
export type Join = { kind: 'first' } | { kind: 'ok' } | { kind: 'gap'; days: number; fixStart: string } | { kind: 'overlap'; days: number; fixStart: string } | { kind: 'unknown' };

export interface ChainItem<T extends HistoryLease> { lease: T; no: number; label: string; join: Join }

/** 第 1 份＝首次租約，之後依序為第 1 次續約、第 2 次續約… */
export function leaseLabel(no: number): string {
  return no === 1 ? '首次租約' : `第 ${no - 1} 次續約`;
}

/** 依開始日由舊到新排序，並算出每份和上一份的銜接情形。 */
export function chainLeases<T extends HistoryLease>(leases: T[]): ChainItem<T>[] {
  const sorted = [...leases].sort((a, b) => (a.start_date ?? '').localeCompare(b.start_date ?? '') || (a.end_date ?? '').localeCompare(b.end_date ?? ''));
  return sorted.map((lease, i) => {
    const prev = sorted[i - 1];
    let join: Join = { kind: 'first' };
    if (prev) {
      if (!prev.end_date || !lease.start_date) join = { kind: 'unknown' };
      else {
        const fixStart = addDays(prev.end_date, 1);
        const diff = daysBetween(fixStart, lease.start_date); // 0＝剛好接上
        join = diff === 0 ? { kind: 'ok' } : diff > 0 ? { kind: 'gap', days: diff, fixStart } : { kind: 'overlap', days: -diff, fixStart };
      }
    }
    return { lease, no: i + 1, label: leaseLabel(i + 1), join };
  });
}

/** 補登更早的合約：預設到期日＝目前最早一份合約開始日的前一天，開始日＝再往前一年。 */
export function backfillDefaults(earliestStart: string | null): { start: string; end: string } | null {
  if (!earliestStart) return null;
  const end = addDays(earliestStart, -1);
  const [y, m, d] = earliestStart.split('-').map(Number) as [number, number, number];
  const s = new Date(Date.UTC(y - 1, m - 1, d));
  if (s.getUTCMonth() !== m - 1) s.setUTCDate(0); // 2/29 → 2/28
  return { start: s.toISOString().slice(0, 10), end };
}
