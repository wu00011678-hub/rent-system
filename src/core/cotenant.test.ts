import { describe, expect, it } from 'vitest';
import { billRentWithFee, cotenantFeeDue, defaultCotenantFee } from './cotenant';
import { settleMoveOut } from './tenancy';
import { contractBody } from './lease-template';

describe('共同承租人加價', () => {
  it('預設 1000，北成路與店面 0', () => {
    expect(defaultCotenantFee('仁和路')).toBe(1000);
    expect(defaultCotenantFee('北成路')).toBe(0);
    expect(defaultCotenantFee('中山路', true)).toBe(0);
  });
  it('兩人在租才收；剩一人或欄位還沒建立都不收', () => {
    expect(cotenantFeeDue(1000, 2)).toBe(1000);
    expect(cotenantFeeDue(1000, 1)).toBe(0);
    expect(cotenantFeeDue(undefined, 2)).toBe(0);
  });
  it('當月帳單：一般加整月，入住首期按日', () => {
    expect(billRentWithFee({ kind: 'regular', due_date: '2027-01-10' }, 7800, 1000)).toBe(8800);
    expect(billRentWithFee({ kind: 'move_in', due_date: '2026-12-10' }, 7800, 0)).toBe(5535);
    expect(billRentWithFee({ kind: 'move_in', due_date: '2026-12-10' }, 7800, 1000)).toBe(6245);
  });
  it('退租結算：按日租金含加價，違約扣款仍以合約月租計', () => {
    const i = { moveOutDate: '2027-03-31', rent: 7800, deposit: 15600, rate: 5, lastReading: 10, finalReading: 10, bills: [], penaltyMonths: 1 };
    const r = settleMoveOut({ ...i, cotenantFee: 1000 });
    expect(r.rentDue).toBe(8800); expect(r.penalty).toBe(7800);
    expect(settleMoveOut(i).rentDue).toBe(7800);
  });
  it('續約書第三條寫合計並註明加價；沒有加價時文字不變', () => {
    const t = { landlordName: '甲', tenantNames: ['乙', '丙'], address: 'x', roomNo: '3A', isShop: false, start: '2027-01-01', end: '2027-12-31', rent: 7800, dueDay: 10, deposit: 15600, depositPaidBy: '2026-01-01', handover: [], sentOn: '2027-01-01', reviewUntil: null };
    expect(contractBody({ ...t, cotenantFee: 1000 })).toContain('每個月新臺幣8,800元整（含共同承租人加價1,000元）。');
    expect(contractBody(t)).toContain('每個月新臺幣7,800元整。');
  });
});
