import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));
const push = vi.hoisted(() => vi.fn(async () => ({ ok: true, status: 200, error: null })));
const reply = vi.hoisted(() => vi.fn(async () => true));
vi.mock('./line/client', () => ({ push, reply }));

import { bindViewer, VIEWER_HELP } from './viewer';
import { notifyUrgentRepair, sendDailyDigest } from './digest';

type Row = Record<string, unknown>;
/** 只支援這些測試用到的查詢語法的記憶體資料庫。 */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: ((r: Row) => boolean)[] = [];
    let op: (() => { error: unknown } | void) | null = null;
    const run = () => {
      const hit = rows.filter((r) => tests.every((t) => t(r)));
      const res = op?.();
      return { data: hit, count: hit.length, error: res?.error ?? null };
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (k: string, v: unknown) => { tests.push((r) => r[k] === v); return q; },
      gte: (k: string, v: string) => { tests.push((r) => String(r[k]) >= v); return q; },
      neq: (k: string, v: unknown) => { tests.push((r) => r[k] !== v); return q; },
      order: () => q,
      in: (k: string, vs: unknown[]) => { tests.push((r) => vs.includes(r[k])); return q; },
      not: (k: string) => { tests.push((r) => r[k] != null); return q; },
      insert: (row: Row) => { op = () => {
        if (name === 'notifications_log' && rows.some((r) => ['kind', 'target', 'scheduled_for'].every((k) => r[k] === row[k]))) return { error: 'dup' };
        rows.push({ at: new Date().toISOString(), ...row });
      }; return q; },
      update: (patch: Row) => { op = () => { rows.filter((r) => tests.every((t) => t(r))).forEach((r) => Object.assign(r, patch)); }; return q; },
      maybeSingle: async () => { const r = run(); return { data: r.data[0] ?? null, error: r.error }; },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const soon = () => new Date(Date.now() + 60_000).toISOString();
const viewer = (over: Row = {}): Row => ({ id: 'v1', name: '長輩', line_user_id: null, bind_code: '123456', bind_expires: soon(), ...over });
beforeEach(() => { push.mockClear(); });

describe('檢視者綁定', () => {
  it('不是綁定文字就不處理', async () => {
    expect(await bindViewer(fakeDb({}), 'U1', '帳單')).toBeNull();
    expect(await bindViewer(fakeDb({}), 'U1', '管理員綁定 123456')).toBeNull();
  });
  it('正確的碼綁定成功，碼隨即失效', async () => {
    const t = { digest_viewers: [viewer()] };
    expect(await bindViewer(fakeDb(t), 'U1', '摘要綁定123456')).toContain('綁定成功');
    expect(t.digest_viewers[0]).toMatchObject({ line_user_id: 'U1', bind_code: null });
    expect(await bindViewer(fakeDb(t), 'U2', '摘要綁定 123456')).toContain('錯誤或已過期');
    expect(await bindViewer(fakeDb(t), 'U1', '摘要綁定 123456')).toBe(VIEWER_HELP);
  });
  it('過期的碼不能用', async () => {
    const t = { digest_viewers: [viewer({ bind_expires: new Date(Date.now() - 1000).toISOString() })] };
    expect(await bindViewer(fakeDb(t), 'U1', '摘要綁定 123456')).toContain('錯誤或已過期');
    expect(t.digest_viewers[0]!.line_user_id).toBeNull();
  });
  it('猜錯 5 次就鎖定，之後正確的碼也不接受', async () => {
    const t = { digest_viewers: [viewer()] };
    const db = fakeDb(t);
    for (let i = 0; i < 5; i++) await bindViewer(db, 'U1', '摘要綁定 000000');
    expect(await bindViewer(db, 'U1', '摘要綁定 123456')).toContain('嘗試次數過多');
    expect(t.digest_viewers[0]!.line_user_id).toBeNull();
  });
});

describe('每晚摘要收件人', () => {
  const tables = () => ({
    admins: [{ id: 'a1', line_user_id: 'UA' }],
    digest_viewers: [viewer({ line_user_id: 'UV' }), viewer({ id: 'v2' }), viewer({ id: 'v3', line_user_id: 'UA' })],
    bills: [{ id: 'b1', status: 'submitted' }],
  });
  const calls = () => push.mock.calls as unknown as [string, { text: string }[]][];
  it('管理員與已綁定的檢視者各一則；未綁定不發、同一個 LINE 不重複；同一天不重發', async () => {
    const db = fakeDb(tables());
    expect((await sendDailyDigest(db)).sent).toBe(2);
    expect(calls().map((c) => c[0])).toEqual(['UA', 'UV']);
    expect(calls()[0]![1][0]!.text).toContain('後台：');
    expect(calls()[1]![1][0]!.text).toContain('待確認匯款 1 筆');
    expect(calls()[1]![1][0]!.text).not.toContain('後台');
    expect((await sendDailyDigest(db)).sent).toBe(0);
  });
  it('延後繳標註：管理員與檢視者的摘要都看得到', async () => {
    const units = { room_no: '3A', buildings: { name: '仁和路' }, tenants: [{ name: '王小明', is_active: true }] };
    await sendDailyDigest(fakeDb({ ...tables(), bills: [{ id: 'b1', kind: 'regular', period: '2027-01', status: 'issued', total: 9000, paid_amount: 0, deferred_until: '2999-02-05', units }] }));
    expect(calls().map((c) => c[0])).toEqual(['UA', 'UV']);
    for (const c of calls()) expect(c[1][0]!.text).toContain('3A 王小明（1月，約定 2/5） 9,000元');
  });
  it('沒有事項不發', async () => {
    await sendDailyDigest(fakeDb({ ...tables(), bills: [] }));
    expect(push).not.toHaveBeenCalled();
  });
  it('緊急報修只通知管理員', async () => {
    await notifyUrgentRepair(fakeDb(tables()), { place: '某路 3A', tenant: '某人', category: '漏水', description: '' });
    expect(calls().map((c) => c[0])).toEqual(['UA']);
  });
});
