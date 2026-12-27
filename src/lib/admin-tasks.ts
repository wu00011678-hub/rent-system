import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { addDays, nextDue, parseTaskPostback, shortDate, taskMessage, type AdminTask, type TaskAction } from '@/core/tasks';
import { boundAdmins } from './digest';
import { push } from './line/client';

const COLS = 'id, title, repeat_rule, month_day, due_on, remind_on, done_at';

/** 未完成的提醒事項，依下次提醒日排序。 */
export async function openTasks(db: SupabaseClient): Promise<AdminTask[]> {
  const { data, error } = await db.from('admin_tasks').select(COLS).is('done_at', null).order('remind_on').order('created_at');
  if (error) throw new Error(`admin_tasks: ${error.message}`);
  return (data ?? []) as AdminTask[];
}

/**
 * 每天早上：把今天該提醒的事項合併成一則，推播給已綁定的管理員。
 * 沒按按鈕的事項隔天會再提醒，直到按「已完成」。同一天同一人只發一次。
 */
export async function sendTaskReminders(db: SupabaseClient) {
  const today = taipeiToday();
  const due = (await openTasks(db)).filter((t) => t.remind_on <= today);
  if (!due.length) return { due: 0, sent: 0 };
  let sent = 0;
  for (const a of await boundAdmins(db)) {
    const { error: dup } = await db.from('notifications_log')
      .insert({ kind: 'admin_task', target: a.id, scheduled_for: today, priority: 'P1', status: 'pending' });
    if (dup) continue; // 今天已發過
    const r = await push(a.line_user_id, [taskMessage(due, '今天要做的事')]).catch((e) => ({ ok: false, error: String(e) }));
    await db.from('notifications_log').update({ status: r.ok ? 'sent' : 'failed', sent_at: r.ok ? new Date().toISOString() : null, error: r.error?.slice(0, 500) ?? null, attempts: 1 })
      .eq('kind', 'admin_task').eq('target', a.id).eq('scheduled_for', today);
    if (r.ok) sent++;
  }
  return { due: due.length, sent };
}

/** 完成或延後「due 這一次」；後台按鈕與 LINE 按鈕共用。回傳要顯示的文字。 */
export async function applyTaskAction(db: SupabaseClient, actor: string, id: string, due: string, action: TaskAction): Promise<string> {
  const { data } = await db.from('admin_tasks').select(COLS).eq('id', id).maybeSingle();
  const t = data as AdminTask | null;
  if (!t) return '這個提醒事項已經刪除了。';
  if (t.done_at || t.due_on !== due) return `「${t.title}」${shortDate(due)} 這一次已經完成過了。`;

  const today = taipeiToday();
  let patch: Partial<AdminTask>, text: string;
  if (action === 'later') {
    // 還沒到提醒日就按延後：從原提醒日往後一天；到期或過期：明天
    const next = addDays(t.remind_on > today ? t.remind_on : today, 1);
    patch = { remind_on: next };
    text = `「${t.title}」已延後，${shortDate(next)}早上再提醒您。`;
  } else {
    const next = nextDue(t, today);
    patch = next ? { due_on: next, remind_on: next } : { done_at: new Date().toISOString() };
    text = `✓「${t.title}」已完成。${next ? `下次提醒：${shortDate(next)}。` : ''}`;
  }
  // 帶上 due_on 條件：同時按兩次也只會前進一次
  const { data: hit, error } = await db.from('admin_tasks').update(patch).eq('id', id).eq('due_on', due).is('done_at', null).select('id');
  if (error) return '儲存失敗，請稍後再按一次。';
  if (!hit?.length) return `「${t.title}」${shortDate(due)} 這一次已經完成過了。`;
  await db.from('audit_log').insert({ actor, action: `task.${action}`, target: id, before: { due_on: t.due_on, remind_on: t.remind_on }, after: patch });
  return text;
}

/** LINE 按鈕：不是提醒事項的按鈕回傳 null；只接受已綁定的管理員。 */
export async function handleTaskPostback(db: SupabaseClient, userId: string, data: string): Promise<string | null> {
  const p = parseTaskPostback(data);
  if (!p) return null;
  const { data: admin } = await db.from('admins').select('id').eq('line_user_id', userId).maybeSingle();
  if (!admin) return '只有管理員可以使用這個按鈕。';
  return applyTaskAction(db, admin.id, p.id, p.due, p.action);
}
