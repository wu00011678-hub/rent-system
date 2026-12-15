import { describe, expect, it } from 'vitest';
import { addDays, addYearsMinusOneDay, defaultRenewalPeriod, parseSignature, renewalBody, rocLong } from './renewal';

const base = {
  landlordName: '王大明', tenantNames: ['陳小華'], place: '仁和路 3A', oldStart: '2025-01-01', oldEnd: '2025-12-31', oldDeposit: 16000,
  start: '2026-01-01', end: '2026-12-31', rent: 8000, deposit: 16000, dueDay: 10, extraTerms: '', sentOn: '2025-12-01', reviewUntil: '2025-12-04',
};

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

describe('續約書全文', () => {
  it('包含租期、租金、押金沿用、電子簽署與審閱期條款', () => {
    const b = renewalBody(base);
    expect(b.split('\n')[0]).toBe('房屋租賃續約書');
    expect(b).toContain('自民國115年1月1日起至民國115年12月31日止');
    expect(b).toContain('每月租金新臺幣8,000元整，乙方應於每月10日前繳納');
    expect(b).toContain('沿用原契約已交付之押金');
    expect(b).toContain('電子簽章法');
    expect(b).toContain('至少3日之審閱期間（至民國114年12月4日）');
    expect(b).toContain('其他約定事項：無');
  });
  it('押金調整與未填押金', () => {
    expect(renewalBody({ ...base, deposit: 17000 })).toContain('押金調整為新臺幣17,000元整（原契約押金16,000元）');
    expect(renewalBody({ ...base, deposit: null })).toContain('押金依原契約約定');
  });
  it('共同承租人並列、其他約定事項帶入', () => {
    const b = renewalBody({ ...base, tenantNames: ['陳小華', '林美玲'], extraTerms: '冷氣每年清洗一次' });
    expect(b).toContain('承租人（乙方）：陳小華、林美玲');
    expect(b).toContain('其他約定事項：冷氣每年清洗一次');
  });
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
