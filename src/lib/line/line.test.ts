import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { verifyLineSignature } from './signature';
import { bankBlock, billText, bindSuccessText } from './messages';

const bank = { bank_name: '台灣銀行', bank_code: '004', bank_account: '123-456-789', bank_account_holder: '王大明' };

describe('LINE webhook 簽章', () => {
  const secret = 'test-secret', body = '{"events":[]}';
  const sig = createHmac('sha256', secret).update(body).digest('base64');
  it('正確簽章通過', () => expect(verifyLineSignature(body, sig, secret)).toBe(true));
  it('內容被改、簽章錯、缺簽章都拒絕', () => {
    expect(verifyLineSignature(body + ' ', sig, secret)).toBe(false);
    expect(verifyLineSignature(body, 'AAAA', secret)).toBe(false);
    expect(verifyLineSignature(body, null, secret)).toBe(false);
    expect(verifyLineSignature(body, sig, '')).toBe(false);
  });
});

describe('LINE 文案', () => {
  it('帳號單獨一行', () => expect(bankBlock(bank)!.split('\n')).toEqual(['匯款帳戶：台灣銀行（004）', '戶名：王大明', '帳號：', '123-456-789']));
  it('未設定帳戶不顯示', () => expect(bankBlock({ ...bank, bank_account: null })).toBeNull());
  it('綁定成功附該棟帳戶', () => {
    const t = bindSuccessText('仁和路', '3A', '王小明', bank);
    expect(t).toContain('綁定成功：仁和路 3A 王小明');
    expect(t).toContain('123-456-789');
  });
  it('帳單：規格 10 節仁和路 3A', () => {
    const t = billText('仁和路 3A', '10 月', { period: '2026-10', rent: 8500, electricity: 465, carry_over: -200, adjustment: 0, water_fee: 0, total: 8765, status: 'issued', hasReading: true }, bank);
    expect(t).toContain('租金 8,500＋電費 465＋前期結轉 −200');
    expect(t).toContain('應繳總額：8,765 元');
  });
  it('帳單：尚未上傳度數（變體 B）', () => {
    const t = billText('仁和路 3A', '10 月', { period: '2026-10', rent: 8500, electricity: 0, carry_over: 0, adjustment: 0, water_fee: 0, total: 8500, status: 'draft', hasReading: false }, bank);
    expect(t).toContain('電費需待您上傳電表度數後計算');
  });
});
