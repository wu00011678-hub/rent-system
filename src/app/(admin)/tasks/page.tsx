import { SubmitButton } from '@/app/SubmitButton';
import { requireAdmin } from '@/lib/auth';
import { openTasks } from '@/lib/admin-tasks';
import { createAdminClient } from '@/lib/supabase/admin';
import { taipeiToday } from '@/core/dates';
import { addDays, repeatText, shortDate, TASK_TITLE_MAX, type AdminTask } from '@/core/tasks';
import { actOnTask, addTask, deleteTask } from './actions';

export const dynamic = 'force-dynamic';

/** 提醒事項：管理員自己要做的事（例如刷簿子），到日子早上推播到 LINE。 */
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const db = createAdminClient();
  const today = taipeiToday();
  const { data: line } = await db.from('admins').select('line_user_id').eq('id', me.id).maybeSingle();
  let tasks: AdminTask[] | null = null;
  try { tasks = await openTasks(db); } catch (e) { console.error(e); }
  const field = 'rounded-lg border border-slate-300 bg-white p-2';

  return (
    <div className="flex flex-col gap-4">
      {sp.ok && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{sp.ok}</p>}
      {sp.err && <p className="rounded-lg bg-red-50 p-3 text-red-700">{sp.err}</p>}
      {tasks === null && <p className="rounded-lg bg-red-50 p-3 text-red-700">讀不到提醒事項，可能是資料庫尚未更新（12_admin_tasks.sql）。</p>}
      {!line?.line_user_id && <p className="rounded-lg bg-orange-50 p-3 text-orange-800">您的 LINE 還沒綁定管理員通知，提醒發不出去。請先到「設定」產生綁定碼。</p>}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-lg font-bold text-navy-800">新增提醒事項</h2>
        <p className="mb-3 text-sm text-slate-500">到了日期，早上 10 點多會用 LINE 提醒您，並附「已完成」「延後一天」按鈕。沒有按的話，隔天會再提醒。</p>
        <form action={addTask} className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-48 flex-1 flex-col gap-1"><span className="text-sm text-slate-600">要做的事</span>
            <input name="title" required maxLength={TASK_TITLE_MAX} placeholder="例如：刷簿子" className={field} /></label>
          <label className="flex flex-col gap-1"><span className="text-sm text-slate-600">提醒日期</span>
            <input type="date" name="date" required min={today} defaultValue={addDays(today, 1)} className={field} /></label>
          <label className="flex flex-col gap-1"><span className="text-sm text-slate-600">重複</span>
            <select name="repeat" defaultValue="monthly" className={field}>
              <option value="monthly">每月同一天</option><option value="weekly">每週同一天</option><option value="none">只提醒一次</option>
            </select></label>
          <SubmitButton className="rounded-lg bg-navy-700 px-4 py-2 text-white">新增</SubmitButton>
        </form>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold text-navy-800">提醒中的事項</h2>
        {tasks?.length === 0 && <p className="rounded-xl bg-white p-4 text-slate-500">還沒有提醒事項。</p>}
        {(tasks ?? []).map((t) => (
          <div key={t.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ${t.remind_on <= today ? 'border-l-4 border-orange-500' : ''}`}>
            <div>
              <b>{t.title}</b>
              <p className="text-sm text-slate-500">
                {repeatText(t)}・{t.remind_on <= today ? <span className="text-orange-700">{shortDate(t.due_on)} 到期，尚未完成</span> : `下次提醒 ${shortDate(t.remind_on)}`}
                {t.remind_on > today && t.remind_on !== t.due_on && `（原定 ${shortDate(t.due_on)}，已延後）`}
              </p>
            </div>
            <div className="flex gap-2">
              {([['done', '已完成', 'bg-navy-700 text-white'], ['later', '延後一天', 'border border-slate-300']] as const).map(([a, label, cls]) => (
                <form key={a} action={actOnTask}>
                  <input type="hidden" name="id" value={t.id} /><input type="hidden" name="due" value={t.due_on} /><input type="hidden" name="action" value={a} />
                  <SubmitButton className={`rounded-lg px-3 py-2 ${cls}`}>{label}</SubmitButton>
                </form>
              ))}
              <form action={deleteTask}><input type="hidden" name="id" value={t.id} /><SubmitButton className="rounded-lg px-3 py-2 text-red-700">刪除</SubmitButton></form>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
