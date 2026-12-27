'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { applyTaskAction } from '@/lib/admin-tasks';
import { createAdminClient } from '@/lib/supabase/admin';
import { taipeiToday } from '@/core/dates';
import { isIsoDate, TASK_TITLE_MAX } from '@/core/tasks';

const back = (key: 'ok' | 'err', msg: string): never => {
  revalidatePath('/tasks');
  redirect(`/tasks?${key}=${encodeURIComponent(msg)}`);
};

export async function addTask(form: FormData) {
  const me = await requireAdmin();
  const title = String(form.get('title') ?? '').trim().slice(0, TASK_TITLE_MAX);
  const date = String(form.get('date') ?? '');
  const repeat = String(form.get('repeat') ?? '');
  if (!title) back('err', '請填要做的事');
  if (!isIsoDate(date) || date < taipeiToday()) back('err', '日期請選今天或之後');
  if (!['none', 'weekly', 'monthly'].includes(repeat)) back('err', '請選擇是否重複');
  const db = createAdminClient();
  const row = { title, repeat_rule: repeat, month_day: Number(date.slice(8, 10)), due_on: date, remind_on: date };
  const { data, error } = await db.from('admin_tasks').insert(row).select('id').single();
  if (error || !data) return back('err', '新增失敗，請再試一次');
  await audit(db, me.id, 'task.added', data.id, null, row);
  back('ok', `已新增「${title}」`);
}

export async function actOnTask(form: FormData) {
  const me = await requireAdmin();
  const action = form.get('action') === 'later' ? 'later' : 'done';
  back('ok', await applyTaskAction(createAdminClient(), me.id, String(form.get('id')), String(form.get('due')), action));
}

export async function deleteTask(form: FormData) {
  const me = await requireAdmin();
  const db = createAdminClient();
  const { data, error } = await db.from('admin_tasks').delete().eq('id', String(form.get('id'))).select('id, title, repeat_rule, due_on').maybeSingle();
  if (error) back('err', '刪除失敗，請再試一次');
  if (data) await audit(db, me.id, 'task.deleted', data.id, data, null);
  back('ok', data ? `已刪除「${data.title}」` : '這個提醒事項已經刪除了');
}
