import { describe, it, expect } from 'vitest';
import { composeMessage } from './notify-text';

const bank = { bank_name: '台灣銀行', bank_code: '004', bank_account: '123-456', bank_account_holder: '王大明' };
const bill = { rent: 8500, electricity: 465, carry_over: -200, adjustment: 0, water_fee: 0, total: 8765, hasReading: true };

describe('推播文案（附錄 A）', () => {
  it('10 日完整帳單＋已繳請忽略＋帳戶', () => {
    const t = composeMessage(['rent_10'], { label: '仁和路 3A', monthLabel: '10 月', bill, bank });
    expect(t).toContain('【仁和路 3A】10 月租金通知');
    expect(t).toContain('應繳總額：8,765 元');
    expect(t).toContain('若您已繳納，請忽略此訊息');
    expect(t).toContain('123-456');
  });
  it('10 日變體 B', () => {
    expect(composeMessage(['rent_10'], { label: '仁和路 3A', monthLabel: '10 月', bill: { ...bill, hasReading: false, total: 8500 }, bank }))
      .toContain('電費需待您上傳電表度數後計算');
  });
  it('22 日語氣較強', () => {
    expect(composeMessage(['rent_22'], { label: '仁和路 3A', monthLabel: '10 月', bill, bank })).toContain('仍未收到，請盡速處理');
  });
  it('同一天合併：帳單＋合約', () => {
    const t = composeMessage(['rent_10', 'lease_45'], { label: '仁和路 3A', monthLabel: '10 月', bill, bank, leaseEnd: '2026-11-24' });
    expect(t).toContain('租金通知');
    expect(t).toContain('115/11/24 到期（剩 45 天）');
  });
});
