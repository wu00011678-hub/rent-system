import { describe, it, expect } from 'vitest';
import { latestByUnit, pickLatest, unpaidBlanks } from './meter';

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

describe('度數空白・未繳標註', () => {
  const b = (period: string, status: string, kind = 'regular') => ({ period, status, kind });
  const months = ['2027-01', '2026-12'];
  const none = () => false;
  it('空白且未收款才標；已繳清、已回報匯款、沒有帳單都不標', () => {
    expect(unpaidBlanks([b('2027-01', 'draft')], months, none)).toEqual([{ period: '2027-01', partial: false }]);
    expect(unpaidBlanks([b('2027-01', 'partial')], months, none)).toEqual([{ period: '2027-01', partial: true }]);
    expect(unpaidBlanks([b('2027-01', 'paid'), b('2026-12', 'submitted')], months, none)).toEqual([]);
    expect(unpaidBlanks([], months, none)).toEqual([]);
  });
  it('有度數的月份不標；兩個月都空白時由舊到新', () => {
    const bills = [b('2027-01', 'draft'), b('2026-12', 'draft')];
    expect(unpaidBlanks(bills, months, (p) => p === '2026-12').map((x) => x.period)).toEqual(['2027-01']);
    expect(unpaidBlanks(bills, months, none).map((x) => x.period)).toEqual(['2026-12', '2027-01']);
  });
  it('入住當月不標，也不把前一位租客的月份算到新租客；退租結清帳單不算', () => {
    expect(unpaidBlanks([b('2027-01', 'issued', 'move_in'), b('2026-12', 'issued')], months, none)).toEqual([]);
    expect(unpaidBlanks([b('2027-01', 'issued', 'final')], months, none)).toEqual([]);
  });
});
