import { describe, expect, it } from 'vitest';
import { checkPaidOn, paidDate } from './paid-on';
import { reportStatus, settledPayments, type ConfirmEvent, type ProofRow, type SettledBill } from './settled';

const bill = (o: Partial<SettledBill> = {}): SettledBill => ({ id: 'b', unit_id: 'u', period: '2027-03', kind: 'regular', reminders_paused: false, deferred_until: null, ...o });
const confirm = (at: string, received = 9500, status = 'paid'): ConfirmEvent => ({ action: 'bill.payment_confirmed', target: 'b', at, before: null, after: { received, status } });
const day = (iso: string) => iso.slice(0, 10);
const run = (e: ConfirmEvent[], b = bill(), proofs: ProofRow[] = []) => settledPayments(e, [b], proofs, day, (p) => p.paid_on ?? day(p.submitted_at));

describe('補繳紀錄', () => {
  it('日期以匯款證明為準；沒有證明用確認收款日', () => {
    const at = '2027-04-09T03:00:00Z';
    expect(run([confirm(at)], bill(), [{ bill_id: 'b', submitted_at: '2027-04-08T03:00:00Z', confirmed_at: '2027-04-09T02:59:59Z' }])[0])
      .toMatchObject({ paidOn: '2027-04-08', hasProof: true, amount: 9500, settled: true });
    expect(run([confirm(at)])[0]).toMatchObject({ paidOn: '2027-04-09', hasProof: false });
  });
  it('有填匯款日就用匯款日；三月底匯款、四月才上傳不算補繳', () => {
    const p = { bill_id: 'b', submitted_at: '2027-04-10T03:00:00Z', confirmed_at: '2027-04-16T03:00:00Z' };
    expect(run([confirm(p.confirmed_at)], bill(), [{ ...p, paid_on: '2027-04-08' }])[0]!.paidOn).toBe('2027-04-08');
    expect(run([confirm(p.confirmed_at)], bill(), [{ ...p, paid_on: '2027-03-31' }])).toEqual([]);
    expect(paidDate({ submitted_at: '2027-04-09T17:00:00Z' })).toBe('2027-04-10');
    expect(checkPaidOn('2027-04-08', '2027-04-10')).toBeNull();
    for (const d of ['2027-04-11', '2026-04-08', '2027-02-30', '']) expect(checkPaidOn(d, '2027-04-10')).toBeTruthy();
  });
  it('分兩次補繳列兩筆，各用自己的證明日期', () => {
    const xs = run([confirm('2027-04-09T03:00:00Z', 5000, 'partial'), confirm('2027-04-20T03:00:00Z', 4500)], bill(), [
      { bill_id: 'b', submitted_at: '2027-04-08T03:00:00Z', confirmed_at: '2027-04-09T03:00:00Z' },
      { bill_id: 'b', submitted_at: '2027-04-19T03:00:00Z', confirmed_at: '2027-04-20T03:00:00Z' }]);
    expect(xs.map((x) => [x.paidOn, x.amount, x.settled])).toEqual([['2027-04-08', 5000, false], ['2027-04-19', 4500, true]]);
  });
  it('當月收到、照舊方式收款、退租結清都不算補繳', () => {
    expect(run([confirm('2027-03-25T03:00:00Z')])).toEqual([]);
    expect(run([confirm('2027-04-09T03:00:00Z')], bill({ reminders_paused: true }))).toEqual([]);
    expect(run([confirm('2027-04-09T03:00:00Z')], bill({ kind: 'final' }))).toEqual([]);
  });
  it('整月標為已收款：有證明才列', () => {
    const e: ConfirmEvent = { action: 'bill.period_marked_paid', target: '2027-03', at: '2027-04-09T03:00:00Z', before: [{ id: 'b', total: 9500, paid_amount: 0 }], after: {} };
    expect(run([e])).toEqual([]);
    expect(run([e], bill(), [{ bill_id: 'b', submitted_at: '2027-04-08T03:00:00Z', confirmed_at: e.at }])).toHaveLength(1);
  });
});

describe('報表的繳納狀態', () => {
  const b = { status: 'issued', period: '2027-03', total: 9500, paid_amount: 0, reminders_paused: false, deferred_until: null as string | null };
  it('不出現內部標註；短繳已併入下月的不重複列未收', () => {
    expect(reportStatus({ ...b, deferred_until: '2027-04-08' }, '2027-04')).toEqual({ status: '未繳', owed: 9500 });
    expect(reportStatus({ ...b, status: 'paid', paid_amount: 9500 }, '2027-04')).toEqual({ status: '已繳', owed: 0 });
    const part = { ...b, status: 'partial', paid_amount: 5000 };
    expect(reportStatus(part, '2027-03')).toEqual({ status: '短繳', owed: 4500 });
    expect(reportStatus(part, '2027-04').owed).toBe(0);
    expect(reportStatus({ ...part, deferred_until: '2027-04-08' }, '2027-04').owed).toBe(4500);
    expect(reportStatus({ ...b, status: 'draft', reminders_paused: true }, '2027-01')).toEqual({ status: '系統外收款', owed: 0 });
  });
});
