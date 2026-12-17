import { describe, it, expect } from 'vitest';
import { daysInMonth, moveInBill, settleMoveOut, moveOutText } from './tenancy';

describe('入住按日計租', () => {
  it('當月天數', () => {
    expect(daysInMonth('2026-12-10')).toBe(31);
    expect(daysInMonth('2026-11-05')).toBe(30);
    expect(daysInMonth('2028-02-01')).toBe(29);
  });
  it('12/10 入住、月租 7800、押金兩個月 → 22 天 5535 + 15600', () => {
    const b = moveInBill({ moveInDate: '2026-12-10', rent: 7800, depositMonths: 2 });
    expect(b).toMatchObject({ period: '2026-12', days: 22, rent: 5535, deposit: 15600, total: 21135, note: '12/10–12/31 共 22 天' });
  });
  it('11/5 入住（30 天）→ 26 天 6760', () => {
    expect(moveInBill({ moveInDate: '2026-11-05', rent: 7800, depositMonths: 2 }).rent).toBe(6760);
  });
  it('1 號入住收整月；押金可手動指定', () => {
    const b = moveInBill({ moveInDate: '2027-01-01', rent: 7800, depositMonths: 2, deposit: 10000 });
    expect(b.rent).toBe(7800); expect(b.deposit).toBe(10000); expect(b.total).toBe(17800);
  });
});

describe('退租押金結算', () => {
  const base = { rent: 7800, deposit: 15600, rate: 5, lastReading: 1250, finalReading: 1310 };
  it('3/20 退租、3 月已繳 7800 → 退 15600 + 2768 − 300 = 18068', () => {
    const r = settleMoveOut({ ...base, moveOutDate: '2027-03-20', bills: [
      { period: '2027-03', rent: 7800, total: 7800, paid_amount: 7800, status: 'paid', carry_over: 0 },
      { period: '2027-02', rent: 7800, total: 8100, paid_amount: 8100, status: 'paid', carry_over: 0 },
    ] });
    expect(r.days).toBe(20); expect(r.rentDue).toBe(5032); expect(r.electricity).toBe(300);
    expect(r.refund).toBe(18068);
  });
  it('違約扣一個月、清潔費、3 月未繳且含上月電費', () => {
    const r = settleMoveOut({ ...base, moveOutDate: '2027-03-20', penaltyMonths: 1, otherDeduction: 1000, otherNote: '清潔費', bills: [
      { period: '2027-03', rent: 7800, total: 8200, paid_amount: 0, status: 'issued', carry_over: 0 },
    ] });
    // 15600 − 5032 − 400 − 300 − 7800 − 1000
    expect(r.refund).toBe(1068);
    expect(r.lines.map((l) => l.amount)).toEqual([15600, -5032, -400, -300, -7800, -1000]);
  });
  it('之前欠款；部分繳納已結轉到下期的不重算', () => {
    const r = settleMoveOut({ ...base, moveOutDate: '2027-03-31', bills: [
      { period: '2027-01', rent: 7800, total: 8000, paid_amount: 7000, status: 'partial', carry_over: 0 },
      { period: '2027-02', rent: 7800, total: 9300, paid_amount: 0, status: 'issued', carry_over: 1000 },
      { period: '2027-03', rent: 7800, total: 7800, paid_amount: 7800, status: 'paid', carry_over: 0 },
    ] });
    expect(r.unpaidBefore).toBe(9300); expect(r.unpaidPeriods).toEqual(['2027-02']);
    expect(r.rentDue).toBe(7800);
    expect(r.refund).toBe(15600 - 7800 + 7800 - 300 - 9300);
  });
  it('押金不夠 → 負數；沒有度數 → 警告', () => {
    const r = settleMoveOut({ ...base, finalReading: null, moveOutDate: '2027-03-10', penaltyMonths: 2, bills: [] });
    expect(r.warnings.length).toBe(1);
    expect(r.refund).toBe(15600 - 2516 - 15600);
    expect(moveOutText('南園街 1B', '2027-03-10', r)).toContain('尚需補繳：2,516 元');
  });
  it('店面不算電費', () => {
    const r = settleMoveOut({ ...base, isShop: true, moveOutDate: '2027-03-31', bills: [] });
    expect(r.electricity).toBe(0); expect(r.warnings).toEqual([]);
  });
});

import { billText } from '../lib/line/messages';
describe('入住首期帳單文字', () => {
  it('顯示按日租金與押金', () => {
    const t = billText('南園街 1B', '12 月', { period: '2026-12', rent: 5535, electricity: 0, carry_over: 0, adjustment: 0, water_fee: 0, total: 21135,
      status: 'issued', hasReading: true, deposit: 15600, prorate_note: '12/10–12/31 共 22 天', kind: 'move_in' },
      { bank_name: null, bank_code: null, bank_account: null, bank_account_holder: null });
    expect(t).toContain('12 月帳單（入住首期）');
    expect(t).toContain('租金（12/10–12/31 共 22 天）5,535＋押金 15,600');
    expect(t).toContain('應繳總額：21,135 元');
  });
});

describe('線下收款更正', () => {
  it('之前未繳改 0、本月已繳填 5300', () => {
    const r = settleMoveOut({ moveOutDate: '2026-12-17', rent: 5300, deposit: 10600, rate: 5, lastReading: 9787, finalReading: 10009,
      bills: [{ period: '2026-10', rent: 5300, total: 6750, paid_amount: 0, status: 'issued', carry_over: 0 },
              { period: '2026-12', rent: 5300, total: 5300, paid_amount: 0, status: 'draft', carry_over: 0 }],
      monthPaidOverride: 5300, unpaidBeforeOverride: 0 });
    expect(r.unpaidBefore).toBe(0); expect(r.lines.some((l) => l.label.startsWith('之前未繳'))).toBe(false);
    expect(r.refund).toBe(10600 - 2906 + 5300 - 1110);
  });
});
