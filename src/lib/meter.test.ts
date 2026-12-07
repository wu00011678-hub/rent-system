import { describe, it, expect } from 'vitest';
import { latestByUnit, pickLatest } from './meter';

describe('上期度數來源', () => {
  it('取月份最新；同月以電表紀錄（管理員更正）為準', () => {
    expect(pickLatest({ period: '2026-10', reading: 100, source: 'bill' }, { period: '2026-11', reading: 150, source: 'meter' })?.reading).toBe(150);
    expect(pickLatest({ period: '2026-11', reading: 160, source: 'bill' }, { period: '2026-11', reading: 150, source: 'meter' })?.reading).toBe(150);
  });
  it('批次：只看指定月份之前，同月多筆取最後輸入', () => {
    const m = latestByUnit(
      [{ unit_id: 'u1', period: '2026-10', curr_reading: 9490 }, { unit_id: 'u1', period: '2026-12', curr_reading: 9900 }],
      [{ unit_id: 'u1', period: '2026-11', reading: 9600, submitted_at: '2026-12-07T01:00:00Z' },
       { unit_id: 'u1', period: '2026-11', reading: 9650, submitted_at: '2026-12-07T02:00:00Z' }],
      '2026-12');
    expect(m.get('u1')).toEqual({ period: '2026-11', reading: 9650, source: 'meter' });
  });
});
