import { describe, expect, it } from 'vitest';
import { backfillDefaults, chainLeases, leaseLabel } from './lease-history';
import { defaultRenewalPeriod } from './renewal';

const L = (id: string, start: string | null, end: string | null) => ({ id, start_date: start, end_date: end });

describe('租客合約歷史', () => {
  it('依開始日排序並標第幾次續約', () => {
    const c = chainLeases([L('c', '2026-08-20', '2027-08-19'), L('a', '2024-08-20', '2025-08-19'), L('b', '2025-08-20', '2026-08-19')]);
    expect(c.map((x) => x.lease.id)).toEqual(['a', 'b', 'c']);
    expect(c.map((x) => x.label)).toEqual(['首次租約', '第 1 次續約', '第 2 次續約']);
    expect(c.map((x) => x.join.kind)).toEqual(['first', 'ok', 'ok']);
  });
  it('中間有空檔或重疊會標出天數與建議開始日', () => {
    const c = chainLeases([L('a', '2025-01-01', '2025-12-31'), L('b', '2026-01-11', '2026-12-31'), L('c', '2026-12-25', '2027-12-24')]);
    expect(c[1]!.join).toEqual({ kind: 'gap', days: 10, fixStart: '2026-01-01' });
    expect(c[2]!.join).toEqual({ kind: 'overlap', days: 7, fixStart: '2027-01-01' });
  });
  it('日期缺漏標為無法判斷', () => {
    expect(chainLeases([L('a', '2025-01-01', null), L('b', '2026-01-01', '2026-12-31')])[1]!.join.kind).toBe('unknown');
  });
  it('標籤', () => expect(leaseLabel(4)).toBe('第 3 次續約'));
  it('補登舊合約預設接在最早一份之前', () => {
    expect(backfillDefaults('2025-08-20')).toEqual({ start: '2024-08-20', end: '2025-08-19' });
    expect(backfillDefaults('2025-01-01')).toEqual({ start: '2024-01-01', end: '2024-12-31' });
    expect(backfillDefaults(null)).toBeNull();
  });
  it('續約開始日一律接在原約到期隔天（即使原約已過期）', () => {
    expect(defaultRenewalPeriod('2026-11-30', '2026-12-15')).toEqual({ start: '2026-12-01', end: '2027-11-30' });
  });
});
