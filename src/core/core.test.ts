import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseBinding, matchTenant, isLocked } from './binding';
import { calcBill, calcElectricity, calcWaterFee, isAbnormalUsage } from './billing';
import { excelSerialToIso, rocToIso, daysBetween } from './dates';
import { planRentReminders, planLeaseReminders, planWaterReminders, mergeByTenant } from './reminders';
import { gateByQuota, buildAdminDigest } from './quota';
import type { Bill, Building, Lease, Tenant, Unit } from './types';

const buildings: Building[] = ['仁和路', '中山路', '南園街', '復華十街', '北成路'].map((n) => ({ id: n, addressKeyword: n }));

describe('日期', () => {
  it('Excel 序號與民國年字串', () => {
    expect(excelSerialToIso(45778)).toBe('2025-05-01');
    expect(rocToIso('0114/08/20')).toBe('2025-08-20');
    expect(daysBetween('2026-12-07', '2027-01-21')).toBe(45);
  });
});

describe('綁定解析', () => {
  const ok = (t: string) => { const r = parseBinding(t, buildings); return r.ok ? [r.value.building.addressKeyword, r.value.roomNo, r.value.phoneLast4] : null; };
  it('標準格式', () => expect(ok('仁和路3A5011')).toEqual(['仁和路', '3A', '5011']));
  it('空白、小寫、全形', () => {
    expect(ok('仁和路 3a 5011')).toEqual(['仁和路', '3A', '5011']);
    expect(ok('仁和路３Ａ５０１１')).toEqual(['仁和路', '3A', '5011']);
  });
  it('復華十街、中山路樓層房號、店面', () => {
    expect(ok('復華十街1B3192')).toEqual(['復華十街', '1B', '3192']);
    expect(ok('中山路3F1234')).toEqual(['中山路', '3F', '1234']);
    expect(ok('北成路店面5011')).toEqual(['北成路', '店面', '5011']);
  });
  it('錯誤格式一律失敗', () => {
    for (const t of ['', '3A5011', '仁和路5011', '仁和路3A50', '台北路3A5011', '仁和路3A50ab']) expect(ok(t)).toBeNull();
  });
  it('房號與手機都符合才綁定；退租清除後失敗', () => {
    const units: Unit[] = [{ id: 'u1', buildingId: '仁和路', roomNo: '3A', type: 'room' }];
    const t: Tenant = { id: 't1', unitId: 'u1', name: 'x', phoneLast4: '5011', lineUserId: null, lineStatus: 'active', isPrimaryContact: true, isActive: true };
    const p = parseBinding('仁和路3A5011', buildings); if (!p.ok) throw new Error();
    expect(matchTenant(p.value, units, [t])?.id).toBe('t1');
    expect(matchTenant(p.value, units, [{ ...t, phoneLast4: null, isActive: false }])).toBeNull();
    expect(matchTenant(p.value, units, [{ ...t, phoneLast4: '9999' }])).toBeNull();
  });
  it('15 分鐘內失敗 5 次鎖定', () => {
    const now = 1_000_000_000;
    expect(isLocked([now - 1000, now - 2000, now - 3000, now - 4000], now)).toBe(false);
    expect(isLocked([now - 1000, now - 2000, now - 3000, now - 4000, now - 5000], now)).toBe(true);
    expect(isLocked([1, 2, 3, 4, 5], now)).toBe(false); // 太久以前
  });
});

describe('帳單計算（規格書第 10 節案例）', () => {
  it('仁和路 1B', () => expect(calcBill({ rent: 5300, prevReading: 9200, currReading: 9490 }).total).toBe(6750));
  it('仁和路 3A（前期結轉 −200）', () => expect(calcBill({ rent: 8500, prevReading: 13930, currReading: 14023, carryOver: -200 }).total).toBe(8765));
  it('復華十街 4B', () => expect(calcBill({ rent: 8500, prevReading: 3089, currReading: 3216, carryOver: -400 }).total).toBe(8735));
  it('度數倒退 → 不完整（待人工確認）', () => {
    expect(calcElectricity(100, 90).ok).toBe(false);
    expect(calcBill({ rent: 5000, prevReading: 100, currReading: 90 }).complete).toBe(false);
  });
  it('未上傳度數 → 不完整；店面無電費', () => {
    expect(calcBill({ rent: 5000 }).complete).toBe(false);
    expect(calcBill({ rent: 38000, isShop: true })).toMatchObject({ total: 38000, electricity: 0, complete: true });
  });
  it('店面水費', () => {
    expect(calcWaterFee(100, 112, 10)).toBe(120);
    expect(calcBill({ rent: 38000, isShop: true, waterFee: 120 }).total).toBe(38120);
    expect(() => calcWaterFee(10, 5, 10)).toThrow();
  });
  it('用電異常', () => {
    expect(isAbnormalUsage(300, [100, 110, 90])).toBe(true);
    expect(isAbnormalUsage(150, [100, 110, 90])).toBe(false);
    expect(isAbnormalUsage(999, [100, 110])).toBe(false);
  });
});

// ── 提醒排程 ──
const mkTenant = (i: number, over: Partial<Tenant> = {}): Tenant => ({
  id: `t${i}`, unitId: `u${i}`, name: `租客${i}`, phoneLast4: '0000', lineUserId: `L${i}`,
  lineStatus: 'active', isPrimaryContact: true, isActive: true, ...over });
const mkBill = (i: number, status: Bill['status'], over: Partial<Bill> = {}): Bill => ({
  id: `b${i}`, unitId: `u${i}`, period: '2026-10', total: 8000, status, hasElectricity: status !== 'draft', remindersPaused: false, ...over });

describe('每月 10／15／22 日提醒', () => {
  const tenants = [1, 2, 3, 4, 5, 6].map((i) => mkTenant(i));
  const bills = [mkBill(1, 'paid'), mkBill(2, 'issued'), mkBill(3, 'partial'), mkBill(4, 'submitted'), mkBill(5, 'draft'), mkBill(6, 'issued', { remindersPaused: true })];
  const run = (today: string, sent = new Set<string>()) => planRentReminders({ today, bills, tenants, sentKeys: sent });

  it('10 日：全部（含已繳、待核對），暫停者除外', () => {
    const r = run('2026-10-10');
    expect(r.messages.map((m) => m.unitId).sort()).toEqual(['u1', 'u2', 'u3', 'u4', 'u5']);
    expect(r.messages.every((m) => m.priority === 'P0')).toBe(true);
    expect(r.skipped).toEqual([{ kind: 'rent_10', unitId: 'u6', reason: 'paused' }]);
  });
  it('10 日：未上傳度數者收到變體 B', () => {
    expect(run('2026-10-10').messages.find((m) => m.unitId === 'u5')?.variant).toBe('B');
  });
  it('15、22 日：只有未繳（issued／partial）', () => {
    for (const d of ['2026-10-15', '2026-10-22'])
      expect(run(d).messages.map((m) => m.unitId).sort()).toEqual(['u2', 'u3']);
  });
  it('棟別未設定收款帳戶 → 不發，列入待處理', () => {
    const r = planRentReminders({ today: '2026-10-10', bills, tenants, sentKeys: new Set(), noBankAccountUnitIds: new Set(['u2']) });
    expect(r.messages.map((m) => m.unitId)).not.toContain('u2');
    expect(r.skipped).toContainEqual({ kind: 'rent_10', unitId: 'u2', reason: 'no_bank_account' });
  });
  it('其他日子不發', () => expect(run('2026-10-11').messages).toEqual([]));
  it('排程重跑不重複發送', () => {
    const first = run('2026-10-10');
    const again = run('2026-10-10', new Set(first.messages.map((m) => m.key)));
    expect(again.messages).toEqual([]);
  });
  it('未綁定、已封鎖者進待處理，不推播', () => {
    const t = [mkTenant(1, { lineUserId: null }), mkTenant(2, { lineStatus: 'blocked' })];
    const r = planRentReminders({ today: '2026-10-10', bills: [mkBill(1, 'issued'), mkBill(2, 'issued')], tenants: t, sentKeys: new Set() });
    expect(r.messages).toEqual([]);
    expect(r.skipped.map((s) => s.reason)).toEqual(['no_line_bound', 'blocked']);
  });
  it('多位承租人只發給主要聯絡人', () => {
    const t = [mkTenant(1, { id: 'a', isPrimaryContact: false, lineUserId: 'LA' }), mkTenant(1, { id: 'b', isPrimaryContact: true, lineUserId: 'LB' })];
    const r = planRentReminders({ today: '2026-10-10', bills: [mkBill(1, 'issued')], tenants: t, sentKeys: new Set() });
    expect(r.messages.map((m) => m.lineUserId)).toEqual(['LB']);
  });
});

describe('合約到期提醒（45／30 天）', () => {
  const tenants = [mkTenant(1), mkTenant(2), mkTenant(3)];
  const lease = (i: number, endDate: string, renewalStatus: Lease['renewalStatus'] = 'pending'): Lease => ({ id: `l${i}`, unitId: `u${i}`, endDate, renewalStatus });
  const today = '2026-12-07';
  it('剛好 45 天發 45 天提醒', () => {
    const r = planLeaseReminders({ today, leases: [lease(1, '2027-01-21')], tenants, sentKeys: new Set() });
    expect(r.messages.map((m) => m.kind)).toEqual(['lease_45']);
  });
  it('剛好 30 天發 30 天提醒', () => {
    const r = planLeaseReminders({ today, leases: [lease(1, '2027-01-06')], tenants, sentKeys: new Set() });
    expect(r.messages.map((m) => m.kind)).toEqual(['lease_30']);
  });
  it('不續租 → 不發 30 天；續約或未回覆 → 仍發', () => {
    const leases = [lease(1, '2027-01-06', 'not_renewing'), lease(2, '2027-01-06', 'renewing'), lease(3, '2027-01-06', 'pending')];
    const r = planLeaseReminders({ today, leases, tenants, sentKeys: new Set() });
    expect(r.messages.map((m) => m.unitId)).toEqual(['u2', 'u3']);
  });
  it('排程漏跑會補發，已發過不重複；尚遠或已過期不發', () => {
    const l = lease(1, '2027-01-18'); // 剩 42 天
    const first = planLeaseReminders({ today, leases: [l], tenants, sentKeys: new Set() });
    expect(first.messages).toHaveLength(1);
    expect(planLeaseReminders({ today, leases: [l], tenants, sentKeys: new Set(first.messages.map((m) => m.key)) }).messages).toEqual([]);
    expect(planLeaseReminders({ today, leases: [lease(1, '2027-06-01'), lease(2, '2026-12-01')], tenants, sentKeys: new Set() }).messages).toEqual([]);
  });
});

describe('合約狀態與店面水表', () => {
  const tenants = [mkTenant(1), mkTenant(2)];
  it('已結束或終止的合約不提醒', () => {
    const leases: Lease[] = [
      { id: 'l1', unitId: 'u1', endDate: '2027-01-06', renewalStatus: 'pending', status: 'ended' },
      { id: 'l2', unitId: 'u2', endDate: '2027-01-06', renewalStatus: 'pending', status: 'terminated' }];
    expect(planLeaseReminders({ today: '2026-12-07', leases, tenants, sentKeys: new Set() }).messages).toEqual([]);
  });
  const water = (today: string, uploaded: string[] = []) =>
    planWaterReminders({ today, shopUnitIds: ['u1'], uploadedUnitIds: new Set(uploaded), tenants, sentKeys: new Set() }).messages;
  it('6、12 月 1 日提醒店面上傳水表', () => {
    expect(water('2026-12-01').map((m) => [m.kind, m.priority])).toEqual([['water_1', 'P3']]);
    expect(water('2026-06-01')).toHaveLength(1);
  });
  it('8 日只提醒未上傳者；其他月份與日期不發', () => {
    expect(water('2026-12-08')).toHaveLength(1);
    expect(water('2026-12-08', ['u1'])).toEqual([]);
    expect(water('2026-11-01')).toEqual([]);
    expect(water('2026-12-02')).toEqual([]);
  });
});

describe('推播額度（輕用量 200 則）', () => {
  it('同一天多項通知合併成一則，優先級取最高', () => {
    const m = (kind: any, priority: any) => ({ key: kind, kind, priority, tenantId: 't1', lineUserId: 'L1', unitId: 'u1' });
    const merged = mergeByTenant([m('rent_10', 'P0'), m('lease_45', 'P2')]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ kinds: ['rent_10', 'lease_45'], priority: 'P0' });
  });
  it('用量達 90%：P2 以下停止、P0／P1 照發', () => {
    const items = [{ priority: 'P2' as const }, { priority: 'P0' as const }, { priority: 'P3' as const }, { priority: 'P1' as const }];
    const g = gateByQuota(items, { used: 180, lowUsed: 50 });
    expect(g.send.map((x) => x.priority)).toEqual(['P0', 'P1']);
    expect(g.deferred).toHaveLength(2);
  });
  it('P2–P4 合計上限 100；達 200 全部停止', () => {
    expect(gateByQuota([{ priority: 'P2' as const }], { used: 50, lowUsed: 100 }).send).toHaveLength(0);
    expect(gateByQuota([{ priority: 'P0' as const }], { used: 200, lowUsed: 0 }).send).toHaveLength(0);
  });
  it('跨過 70% 時提醒管理員', () => {
    expect(gateByQuota([{ priority: 'P0' as const }], { used: 139, lowUsed: 0 }).warn70).toBe(true);
    expect(gateByQuota([{ priority: 'P0' as const }], { used: 10, lowUsed: 0 }).warn70).toBe(false);
  });
  it('管理員彙整：無事件不發', () => {
    expect(buildAdminDigest([{ label: '新綁定', count: 0 }])).toBeNull();
    expect(buildAdminDigest([{ label: '新綁定', count: 2 }])).toContain('新綁定：2');
  });
});

describe('整月模擬：36 間在租，推播總數應遠低於 200', () => {
  it('估計情境', () => {
    const N = 36;
    const tenants = Array.from({ length: N }, (_, i) => mkTenant(i + 1));
    const statuses = (unpaidAt15: number, unpaidAt22: number) => (day: number): Bill[] =>
      tenants.map((_, i) => mkBill(i + 1, i < (day === 15 ? unpaidAt15 : day === 22 ? unpaidAt22 : 0) ? 'issued' : 'paid'));
    const bill = statuses(8, 4);
    let sent = new Set<string>(), total = 0;
    for (const d of [10, 15, 22]) {
      const day = `2026-10-${d}`;
      const r = planRentReminders({ today: day, bills: bill(d), tenants, sentKeys: sent });
      const g = gateByQuota(mergeByTenant(r.messages), { used: total, lowUsed: 0 });
      total += g.send.length; r.messages.forEach((m) => sent.add(m.key));
    }
    expect(total).toBe(36 + 8 + 4);
    expect(total + 6 + 8 + 2 + 10).toBeLessThan(100); // 加上合約、維修、水表、管理員彙整的估計
  });
});

// 真實租客資料不進版控：有 data/seed.json 時才跑（本機或專案檔案）
const SEED_URL = new URL('../../data/seed.json', import.meta.url);
describe.skipIf(!existsSync(SEED_URL))('真實資料交叉驗證（115年10月租金明細）', () => {
  const seed = existsSync(SEED_URL) ? JSON.parse(readFileSync(SEED_URL, 'utf8')) : { buildings: [], units: [], bills: [], tenants: [] };
  it('36 間套房＋1 間店面，5 棟', () => {
    expect(seed.buildings).toHaveLength(5);
    expect(seed.units).toHaveLength(37);
    expect(seed.units.filter((u: any) => u.type === 'shop')).toHaveLength(1);
  });
  it('每一列的電費與應繳，程式計算結果都與 Excel 一致', () => {
    for (const b of seed.bills) {
      const r = calcBill({ rent: b.rent, prevReading: b.prev_reading, currReading: b.curr_reading, carryOver: b.carry_over, isShop: b.is_shop });
      expect(r.total, `${b.building} ${b.room_no}`).toBe(b.sheet_total);
      if (!b.is_shop) expect(r.electricity, `${b.building} ${b.room_no}`).toBe(b.sheet_electricity);
    }
  });
  it('所有租客綁定格式都可由「棟別＋房號＋後四碼」解析', () => {
    for (const t of seed.tenants) {
      const r = parseBinding(`${t.building}${t.room_no}1234`, buildings);
      expect(r.ok, `${t.building}${t.room_no}`).toBe(true);
      if (r.ok) expect([r.value.building.addressKeyword, r.value.roomNo]).toEqual([t.building, t.room_no]);
    }
  });
});
