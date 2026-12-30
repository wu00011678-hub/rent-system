import { describe, expect, it } from 'vitest';
import { checkDeferDate, deferralState, frequentLate, lateMonths, type LateBill } from './late';
import { planDeferredMeterReminders, planDeferredReminders, planRentReminders } from './reminders';
import type { Bill, Tenant } from './types';
import { composeMessage } from '@/lib/notify-text';
import { formatDeferrals, findPending, type DeferredItem } from '@/lib/pending';

const tenant: Tenant = { id: 't1', unitId: 'u1', name: '王小明', phoneLast4: null, lineUserId: 'U1', lineStatus: 'active', isPrimaryContact: true, isActive: true };
const bill = (o: Partial<Bill> = {}): Bill => ({ id: 'b1', unitId: 'u1', period: '2027-01', total: 9000, status: 'issued', hasElectricity: true, remindersPaused: false, deferredUntil: null, ...o });

describe('延後繳：提醒', () => {
  const rent = (today: string, b: Bill) => planRentReminders({ today, bills: [b], tenants: [tenant], sentKeys: new Set() }).messages.length;
  const due = (today: string, b: Bill, reminded: string[] = []) => planDeferredReminders({ today, bills: [b], tenants: [tenant], remindedBillIds: new Set(reminded) }).messages.length;
  it('約定日前 10／15／22 日都不催，沒約定或約定日已過就照常催', () => {
    const b = bill({ deferredUntil: '2027-02-05' });
    for (const d of ['2027-01-10', '2027-01-15', '2027-01-22']) { expect(rent(d, b)).toBe(0); expect(rent(d, bill())).toBe(1); }
    expect(rent('2027-01-22', bill({ deferredUntil: '2027-01-20' }))).toBe(1);
  });
  it('約定日當天還沒繳提醒一次（跨月也會），已繳、已回報、已提醒過都不發', () => {
    const b = bill({ deferredUntil: '2027-02-05' });
    expect(due('2027-02-04', b)).toBe(0);
    expect(due('2027-02-05', b)).toBe(1);
    expect(due('2027-02-06', b, ['b1'])).toBe(0);
    expect(due('2027-02-20', b)).toBe(0);
    expect(due('2027-02-05', { ...b, status: 'paid' })).toBe(0);
    expect(due('2027-02-05', { ...b, status: 'submitted' })).toBe(0);
  });
  it('約定日剛好是 22 日：只發一則，不重複催', () => {
    const b = bill({ deferredUntil: '2027-01-22' });
    expect(rent('2027-01-22', b) + due('2027-01-22', b)).toBe(1);
  });
  it('給租客的文字不出現內部標註', () => {
    const bank = { bank_name: '測試銀行', bank_code: '000', bank_account: '123', bank_account_holder: '測試' };
    const text = composeMessage(['rent_deferred'], { label: '仁和路 3A', monthLabel: '2 月', bank, dueBills: [{ monthLabel: '1 月', owed: 9000, hasReading: true }] });
    expect(text).toContain('1 月款項 9,000 元');
    expect(text).toContain('帳號：');
    expect(text).not.toMatch(/延後|遲繳|約定/);
  });
});

describe('延後繳：仍要上傳電表', () => {
  const b = bill({ status: 'draft', hasElectricity: false, deferredUntil: '2027-02-05' });
  const n = (today: string, x: Bill = b, up: string[] = []) => planDeferredMeterReminders({ today, bills: [x], tenants: [tenant], sentKeys: new Set(), uploadedUnitIds: new Set(up) }).messages.length;
  it('10／15／22 日還沒上傳就提醒；上傳後、跨月、沒延後、暫停提醒的不發', () => {
    for (const d of ['2027-01-10', '2027-01-15', '2027-01-22']) expect(n(d)).toBe(1);
    expect(n('2027-01-12')).toBe(0);
    expect(n('2027-01-15', b, ['u1'])).toBe(0);
    expect(n('2027-01-15', { ...b, status: 'issued', hasElectricity: true })).toBe(0);
    expect(n('2027-01-15', { ...b, deferredUntil: null })).toBe(0);
    expect(n('2027-01-15', { ...b, remindersPaused: true })).toBe(0);
    expect(n('2027-02-10', { ...b, deferredUntil: '2027-02-20' })).toBe(0);
  });
  it('文字只提電表，不催繳也不透露標註', () => {
    const text = composeMessage(['meter_deferred'], { label: '仁和路 3A', monthLabel: '1 月', bank: { bank_name: 'x', bank_code: '0', bank_account: '123', bank_account_holder: 'x' } });
    expect(text).toContain('電表度數');
    expect(text).not.toMatch(/延後|約定|未收到|匯款|帳號/);
  });
});

describe('約定日期檢查', () => {
  it('必須在今天之後、三個月內、真的存在', () => {
    expect(checkDeferDate('2027-02-05', '2027-01-08')).toBeNull();
    for (const d of ['2027-01-08', '2028-02-05', '2027-02-30', 'abc']) expect(checkDeferDate(d, '2027-01-08')).toBeTruthy();
  });
  it('繳清或已回報後標註自動消失', () => {
    expect(deferralState({ status: 'issued', deferred_until: '2027-02-05' }, '2027-02-04')).toBe('waiting');
    expect(deferralState({ status: 'issued', deferred_until: '2027-02-05' }, '2027-02-05')).toBe('due');
    expect(deferralState({ status: 'paid', deferred_until: '2027-02-05' }, '2027-02-06')).toBeNull();
  });
});

describe('摘要', () => {
  it('延後繳與一般未繳分開列', () => {
    const b = { unit_id: 'a', period: '2027-01', status: 'issued', kind: 'regular', total: 9000, paid_amount: 0, reminders_paused: false, deferred_until: '2027-02-05' };
    expect(findPending({ today: '2027-01-20', units: [{ id: 'a', building: '仁和路', room_no: '3A', type: 'room', names: ['王小明'] }], bills: [b], readUnitIds: new Set() }).payment).toEqual([]);
    const x: DeferredItem = { building: '仁和路', room_no: '3A', names: ['王小明'], period: '2027-01', status: 'issued', owed: 9000, deferred_until: '2027-02-05' };
    expect(formatDeferrals([x], '2027-01-20')).toEqual(['・延後繳 1 筆（約定日前不催繳）：', '　仁和路：3A 王小明（1月，約定 2/5） 9,000元']);
    expect(formatDeferrals([x], '2027-02-06')[0]).toBe('・約定日已到還沒繳 1 筆：');
  });
});

describe('經常遲繳', () => {
  const lb = (period: string, o: Partial<LateBill> = {}): LateBill => ({ id: period, unit_id: 'u1', period, kind: 'regular', status: 'paid', due_date: `${period}-10`, reminders_paused: false, deferred_until: null, ...o });
  const run = (today: string, bills: LateBill[], paid: Record<string, string> = {}, turnover?: Map<string, string>) =>
    lateMonths({ today, bills, lastPaidOn: new Map(Object.entries(paid)), turnover }).get('u1') ?? [];
  it('15 日匯款不算，16 日算；還沒繳的過了 15 日也算', () => {
    expect(run('2027-02-20', [lb('2027-01')], { '2027-01': '2027-01-15' })).toEqual([]);
    expect(run('2027-02-20', [lb('2027-01')], { '2027-01': '2027-01-16' })).toEqual(['2027-01']);
    expect(run('2027-02-15', [lb('2027-02', { status: 'issued' })])).toEqual([]);
    expect(run('2027-02-16', [lb('2027-02', { status: 'issued' })])).toEqual(['2027-02']);
  });
  it('收現金沒有日期：設過延後繳才算', () => {
    expect(run('2027-02-20', [lb('2027-01')])).toEqual([]);
    expect(run('2027-02-20', [lb('2027-01', { deferred_until: '2027-02-05' })])).toEqual(['2027-01']);
  });
  it('只看近 6 個月、上線後、同一位租客；滿 3 次才算經常', () => {
    const late = (p: string) => lb(p, { status: 'issued' });
    const xs = ['2026-12', '2027-01', '2027-02', '2027-03'].map(late);
    expect(run('2027-03-20', xs)).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(run('2027-07-20', xs)).toEqual(['2027-02', '2027-03']);
    expect(run('2027-03-20', xs, {}, new Map([['u1', '2027-02']]))).toEqual(['2027-03']);
    expect(frequentLate(new Map([['a', ['1', '2']], ['b', ['1', '2', '3']]])).has('a')).toBe(false);
    expect(frequentLate(new Map([['b', ['1', '2', '3']]])).has('b')).toBe(true);
  });
});
