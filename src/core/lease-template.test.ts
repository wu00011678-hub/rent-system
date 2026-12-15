import { describe, expect, it } from 'vitest';
import { contractBody, leaseLength, type ContractTerms } from './lease-template';

const base: ContractTerms = {
  landlordName: '王大明', tenantNames: ['陳小華'], address: '台南市北區北成路73號', roomNo: '3A', isShop: false,
  start: '2027-01-01', end: '2027-12-31', rent: 8000, dueDay: 10, deposit: 16000, depositPaidBy: '2026-01-01',
  handover: ['衣櫥', '冷氣遙控器'], sentOn: '2026-12-15', reviewUntil: '2026-12-18',
};

describe('租期長度', () => {
  it('整年與月', () => {
    expect(leaseLength('2027-01-01', '2027-12-31')).toEqual({ years: 1, months: 0 });
    expect(leaseLength('2027-03-10', '2027-09-09')).toEqual({ years: 0, months: 6 });
    expect(leaseLength('2027-01-01', '2028-06-30')).toEqual({ years: 1, months: 6 });
  });
});

describe('續約契約全文（照紙本條文）', () => {
  const b = contractBody(base);
  it('帶入雙方、地址房號、租期、租金、繳費日、押金', () => {
    expect(b).toContain('立房屋租賃契約 出租人：王大明（以下簡稱甲方）');
    expect(b).toContain('立房屋租賃契約 承租人：陳小華（以下簡稱乙方）');
    expect(b).toContain('乙方連帶保證人（或同住人）：無（以下簡稱丙方）');
    expect(b).toContain('第一條：租賃標的所在及使用範圍（地址）：台南市北區北成路73號（3A）');
    expect(b).toContain('第二條：租賃期限，經甲乙雙方洽訂為1年0個月。');
    expect(b).toContain('租期：自民國116年1月1日至民國116年12月31日止。');
    expect(b).toContain('第三條：租金（不含稅金）每個月新臺幣8,000元整。');
    expect(b).toContain('第五條：租金應於每月10日以前');
    expect(b).toContain('第九條：乙方應於115年1月1日前，交付甲方新臺幣16,000元整。');
    expect(b).toContain('只能一人居住');
    expect(b).toContain('本房屋係供■居住 □營業使用');
    expect(b).toContain('＊入住人數1人');
  });
  it('原文條款逐字保留，含特約條款與點交附件', () => {
    expect(b).toContain('第八條：租金違約逾期未繳納，且超過二十五天以上經甲方多次催告仍不履約');
    expect(b).toContain('第四十五條：特約條款及相關附件視為本契約之一');
    expect(b).toContain('＊租金逾期七日未繳，出租人得向承租人要求違約金1000元');
    expect(b).toContain('衣櫥10000元 ■');
    expect(b).toContain('電視機12000元 □');
  });
  it('條號連續、只多一條電子簽署（第四十六條）、簽名前確認', () => {
    const nums = [...b.matchAll(/^第([一二三四五六七八九十]+)條：/gm)].map((m) => m[1]);
    expect(nums.length).toBe(46);
    expect(new Set(nums).size).toBe(46);
    expect(b).toContain('乙方確認已詳細閱讀本契約全部條文、特約條款及點交附件');
    expect(b).toContain('第四十六條：本契約為續約，甲、乙、丙方同意依電子簽章法以電子方式簽署');
    expect(b).toContain('至民國115年12月18日'); // 有設審閱期時
  });
  it('共同承租人為丙方、二人居住；店面勾營業', () => {
    const c = contractBody({ ...base, tenantNames: ['陳小華', '林美玲'], isShop: true });
    expect(c).toContain('乙方連帶保證人（或同住人）：林美玲（以下簡稱丙方）');
    expect(c).toContain('只能二人居住');
    expect(c).toContain('本房屋係供□居住 ■營業使用');
    expect(c).toContain('乙方及丙方確認已詳細閱讀');
    expect(contractBody({ ...base, reviewUntil: null })).not.toContain('審閱期間');
  });
});
