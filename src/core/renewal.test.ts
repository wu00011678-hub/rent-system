import { describe, expect, it } from 'vitest';
import { addDays, addYearsMinusOneDay, defaultRenewalPeriod, parseSignature, rocLong } from './renewal';

describe('續約日期', () => {
  it('加天數跨月跨年', () => {
    expect(addDays('2025-12-30', 3)).toBe('2026-01-02');
  });
  it('一年後前一天，閏日處理', () => {
    expect(addYearsMinusOneDay('2026-01-01', 1)).toBe('2026-12-31');
    expect(addYearsMinusOneDay('2026-03-10', 1)).toBe('2027-03-09');
    expect(addYearsMinusOneDay('2028-02-29', 1)).toBe('2029-02-28');
  });
  it('預設期間：原約到期隔天起一年；原約已過期則從今天起', () => {
    expect(defaultRenewalPeriod('2026-12-31', '2026-12-15')).toEqual({ start: '2027-01-01', end: '2027-12-31' });
    expect(defaultRenewalPeriod('2026-11-30', '2026-12-15')).toEqual({ start: '2026-12-15', end: '2027-12-14' });
    expect(defaultRenewalPeriod(null, '2026-12-15').start).toBe('2026-12-15');
  });
  it('民國日期', () => expect(rocLong('2026-01-05')).toBe('民國115年1月5日'));
});

describe('簽名圖檢查', () => {
  const png = (n: number) => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(n)]).toString('base64')}`;
  it('接受 PNG', () => expect(parseSignature(png(5000))).toBeInstanceOf(Uint8Array));
  it('拒絕空白、非 PNG、過小、過大', () => {
    expect(parseSignature('')).toBe('請先簽名');
    expect(parseSignature(`data:image/png;base64,${Buffer.alloc(5000).toString('base64')}`)).toBe('簽名格式不正確');
    expect(parseSignature(png(10))).toBe('簽名太簡短，請重新簽名');
    expect(parseSignature(png(400_000))).toBe('簽名檔太大，請清除後重簽');
  });
});
