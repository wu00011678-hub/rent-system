import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));
const push = vi.hoisted(() => vi.fn(async () => ({ ok: true, status: 200, error: null as string | null })));
vi.mock('./line/client', () => ({ push, reply: vi.fn() }));

import { handleTaskPostback, sendTaskReminders } from './admin-tasks';
import { nextDue, parseTaskPostback, taskMessage, taskPostback, type AdminTask } from '@/core/tasks';

const ID = '11111111-1111-4111-8111-111111111111';
const task = (o: Partial<AdminTask> = {}): AdminTask =>
  ({ id: ID, title: '刷簿子', repeat_rule: 'monthly', month_day: 25, due_on: '2027-01-25', remind_on: '2027-01-25', done_at: null, ...o });

type Row = Record<string, unknown>;
/** 只支援這些測試用到的查詢語法的記憶體資料庫。 */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: ((r: Row) => boolean)[] = [];
    let op: ((hit: Row[]) => unknown) | null = null;
    const run = () => {
      const hit = rows.filter((r) => tests.every((t) => t(r)));
      const error = op?.(hit) ?? null;
      return { data: hit.map((r) => ({ ...r })), error };
    };
    const q: Record<string, unknown> = {
      select: () => q, order: () => q,
      eq: (k: string, v: unknown) => { tests.push((r) => r[k] === v); return q; },
      is: (k: string) => { tests.push((r) => r[k] == null); return q; },
      not: (k: string) => { tests.push((r) => r[k] != null); return q; },
      insert: (row: Row) => { op = () => {
        if (name === 'notifications_log' && rows.some((r) => ['kind', 'target', 'scheduled_for'].every((k) => r[k] === row[k]))) return 'dup';
        rows.push({ ...row }); return null;
      }; return q; },
      update: (patch: Row) => { op = (hit) => { hit.forEach((r) => Object.assign(r, patch)); return null; }; return q; },
      maybeSingle: async () => { const r = run(); return { data: r.data[0] ?? null, error: r.error }; },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}
const at = (iso: string) => vi.setSystemTime(new Date(`${iso}T10:00:00+08:00`));
const tables = (t: AdminTask = task()) => ({ admin_tasks: [t as unknown as Row], admins: [{ id: 'a1', line_user_id: 'UA' }], audit_log: [] as Row[] });

beforeEach(() => { vi.useFakeTimers(); push.mockClear(); });
afterEach(() => { vi.useRealTimers(); });

describe('下一次日期', () => {
  it('每月：沒有那一天就用月底，之後回到原本的日子', () => {
    const t = { repeat_rule: 'monthly' as const, month_day: 31 };
    expect(nextDue({ ...t, due_on: '2027-01-31' }, '2027-01-31')).toBe('2027-02-28');
    expect(nextDue({ ...t, due_on: '2027-02-28' }, '2027-02-28')).toBe('2027-03-31');
    expect(nextDue({ ...t, due_on: '2026-12-31' }, '2026-12-31')).toBe('2027-01-31');
  });
  it('每週、不重複；拖很久才完成時跳過已過去的日子', () => {
    expect(nextDue(task({ repeat_rule: 'weekly' }), '2027-01-26')).toBe('2027-02-01');
    expect(nextDue(task({ repeat_rule: 'none' }), '2027-01-25')).toBeNull();
    expect(nextDue(task(), '2027-03-02')).toBe('2027-03-25');
  });
});

describe('按鈕', () => {
  it('按鈕資料可還原；續約按鈕不會被誤認', () => {
    expect(parseTaskPostback(taskPostback(task(), 'later'))).toEqual({ id: ID, due: '2027-01-25', action: 'later' });
    expect(parseTaskPostback('lease=abc&r=renewing')).toBeNull();
  });
  it('已完成：排到下個月；再按舊訊息不會多跳一個月', async () => {
    at('2027-01-25'); const t = tables(); const db = fakeDb(t);
    expect(await handleTaskPostback(db, 'UA', taskPostback(task(), 'done'))).toContain('下次提醒：2/25（四）');
    expect(await handleTaskPostback(db, 'UA', taskPostback(task(), 'done'))).toContain('已經完成過了');
    expect(await handleTaskPostback(db, 'UA', taskPostback(task(), 'later'))).toContain('已經完成過了');
    expect(t.admin_tasks[0]).toMatchObject({ due_on: '2027-02-25', remind_on: '2027-02-25' });
    expect(t.audit_log).toHaveLength(1);
  });
  it('延後一天：明天再提醒，之後完成仍回到每月原本的日子', async () => {
    at('2027-01-25'); const t = tables(); const db = fakeDb(t);
    expect(await handleTaskPostback(db, 'UA', taskPostback(task(), 'later'))).toContain('1/26（二）');
    expect((await sendTaskReminders(db)).due).toBe(0);
    at('2027-01-26');
    expect((await sendTaskReminders(db)).sent).toBe(1);
    await handleTaskPostback(db, 'UA', taskPostback(task(), 'done'));
    expect(t.admin_tasks[0]).toMatchObject({ due_on: '2027-02-25' });
  });
  it('不重複的事項完成後就結束', async () => {
    at('2027-01-25'); const t = tables(task({ repeat_rule: 'none' })); const db = fakeDb(t);
    await handleTaskPostback(db, 'UA', taskPostback(task(), 'done'));
    expect(t.admin_tasks[0]!.done_at).not.toBeNull();
    at('2027-01-26'); expect((await sendTaskReminders(db)).due).toBe(0);
  });
  it('不是管理員按了沒有作用', async () => {
    at('2027-01-25'); const t = tables(); const db = fakeDb(t);
    expect(await handleTaskPostback(db, 'UX', taskPostback(task(), 'done'))).toContain('只有管理員');
    expect(t.admin_tasks[0]!.due_on).toBe('2027-01-25');
  });
});

describe('每天早上的提醒', () => {
  it('到期才發、同一天只發一次、沒按的隔天再提醒', async () => {
    const db = fakeDb(tables());
    at('2027-01-24'); expect(await sendTaskReminders(db)).toEqual({ due: 0, sent: 0 });
    at('2027-01-25'); expect((await sendTaskReminders(db)).sent).toBe(1);
    expect((await sendTaskReminders(db)).sent).toBe(0);
    at('2027-01-26'); expect((await sendTaskReminders(db)).sent).toBe(1);
  });
  it('訊息每項都有兩個按鈕，超過 10 項會提示', () => {
    const s = JSON.stringify(taskMessage(Array.from({ length: 12 }, () => task()), '今天要做的事'));
    expect(s.match(/"postback"/g)).toHaveLength(20);
    expect(s).toContain('還有 2 項');
  });
});
