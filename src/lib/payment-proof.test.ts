import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));
const push = vi.hoisted(() => vi.fn(async (_to: string, _m: { text: string }[]): Promise<{ ok: boolean; status: number; error: string | null }> => ({ ok: true, status: 200, error: null })));
vi.mock('./line/client', () => ({ push }));

import { notifyPaymentProof, proofText, type ProofNotice } from './digest';

type Row = Record<string, unknown>;
function fakeDb(admins: Row[], logs: Row[]) {
  const from = (name: string) => {
    if (name === 'admins') return { select: () => ({ not: async () => ({ data: admins.filter((a) => a.line_user_id) }) }) };
    return {
      insert: async (row: Row) => {
        if (logs.some((l) => ['kind', 'target', 'bill_id', 'scheduled_for'].every((k) => l[k] === row[k]))) return { error: 'dup' };
        logs.push({ ...row }); return { error: null };
      },
      update: (patch: Row) => {
        const where: [string, unknown][] = [];
        const q = { eq: (k: string, v: unknown) => { where.push([k, v]); return q; },
          then: (ok: (v: unknown) => unknown) => { logs.filter((l) => where.every(([k, v]) => l[k] === v)).forEach((l) => Object.assign(l, patch)); return Promise.resolve({ error: null }).then(ok); } };
        return q;
      },
    };
  };
  return { from } as unknown as SupabaseClient;
}
const notice = (over: Partial<ProofNotice> = {}): ProofNotice =>
  ({ billId: 'b1', place: '仁和路 3A', tenant: '王小明', period: '2027-01', amount: 9200, owed: 9200, paidOn: '2027-01-08', last5: '', ...over });
beforeEach(() => { push.mockClear(); });

describe('匯款證明即時通知', () => {
  it('列出房號、月份、金額、匯款日期與核對連結；金額相符不標警告', () => {
    const t = proofText(notice({ last5: '12345' }));
    for (const s of ['仁和路 3A 王小明', '1 月租金，匯款 9,200 元', '匯款日期：1/8（後五碼 12345）', '/payments']) expect(t).toContain(s);
    expect(t).not.toContain('⚠');
  });
  it('金額不符標出差額；應繳金額未定時不比較', () => {
    expect(proofText(notice({ amount: 9000 }))).toContain('應繳 9,200 元，少 200 元');
    expect(proofText(notice({ amount: 9300 }))).toContain('多 100 元');
    expect(proofText(notice({ amount: 9000, owed: null }))).not.toContain('⚠');
  });
  it('只發給已綁定的管理員；同一張帳單當天重傳不再發，不同帳單照發', async () => {
    const logs: Row[] = [], db = fakeDb([{ id: 'a1', line_user_id: 'U1' }, { id: 'a2', line_user_id: null }], logs);
    await notifyPaymentProof(db, notice());
    await notifyPaymentProof(db, notice({ amount: 100 }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toBe('U1');
    await notifyPaymentProof(db, notice({ billId: 'b2' }));
    expect(push).toHaveBeenCalledTimes(2);
    expect(logs.map((l) => l.status)).toEqual(['sent', 'sent']);
  });
  it('推播失敗或連線中斷都不丟出錯誤，紀錄為失敗', async () => {
    const logs: Row[] = [], db = fakeDb([{ id: 'a1', line_user_id: 'U1' }], logs);
    push.mockResolvedValueOnce({ ok: false, status: 429, error: 'limit' });
    await notifyPaymentProof(db, notice());
    push.mockRejectedValueOnce(new Error('timeout'));
    await notifyPaymentProof(db, notice({ billId: 'b2' }));
    expect(logs.map((l) => l.status)).toEqual(['failed', 'failed']);
  });
});
