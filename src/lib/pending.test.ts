import { describe, it, expect } from 'vitest';
import { findPending, formatPending, type PendingBill, type PendingUnit } from './pending';

const units: PendingUnit[] = [
  { id: 'a', building: '仁和路', room_no: '3A', type: 'room', names: ['王小明'] },
  { id: 'b', building: '仁和路', room_no: '2B', type: 'room', names: ['陳美玲', '林大同'] },
  { id: 'c', building: '復華十街', room_no: '1A', type: 'room', names: ['張三'] },
  { id: 's', building: '北成路', room_no: '店面', type: 'shop', names: ['李四'] },
];
const bill = (unit_id: string, o: Partial<PendingBill> = {}): PendingBill =>
  ({ unit_id, period: '2027-01', status: 'draft', kind: 'regular', total: 9000, paid_amount: 0, reminders_paused: false, ...o });

describe('還沒上傳名單', () => {
  it('電表：待度數且沒有度數紀錄才列；店面、入住當月、已補登都不列', () => {
    const p = findPending({
      today: '2027-01-05', units,
      bills: [bill('a'), bill('b', { kind: 'move_in' }), bill('c'), bill('s')],
      readUnitIds: new Set(['c']),
    });
    expect(p.meter.map((x) => x.room_no)).toEqual(['3A']);
  });
  it('匯款：本月 10 日起才列，前月未繳一律列；已回報（待核對）不列', () => {
    const bills = [bill('a', { status: 'issued' }), bill('b', { status: 'submitted' }), bill('c', { period: '2026-12', status: 'partial', paid_amount: 4000 })];
    expect(findPending({ today: '2027-01-09', units, bills, readUnitIds: new Set() }).payment.map((x) => x.room_no)).toEqual(['1A']);
    expect(findPending({ today: '2027-01-10', units, bills, readUnitIds: new Set() }).payment.map((x) => x.room_no)).toEqual(['3A', '1A']);
  });
  it('暫停提醒的帳單、沒綁定的房間不列', () => {
    const p = findPending({ today: '2027-01-12', units, bills: [bill('a', { status: 'issued', reminders_paused: true }), bill('zz', { status: 'issued' })], readUnitIds: new Set() });
    expect(p.payment).toEqual([]);
  });
  it('依棟分組的文字', () => {
    const p = findPending({
      today: '2027-01-12', units,
      bills: [bill('a'), bill('b'), bill('c', { period: '2026-12', status: 'issued', total: 8765 })],
      readUnitIds: new Set(),
    });
    expect(formatPending(p, '2027-01-12')).toEqual([
      '・還沒上傳電表 2 間：', '　仁和路：2B 陳美玲/林大同、3A 王小明',
      '・還沒匯款 1 筆：', '　復華十街：1A 張三（115年12月） 8,765元',
    ]);
  });
});
