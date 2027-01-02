import { requireAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { LockForm } from '../LockForm';
import { updateRepair } from './actions';

const STATUS: Record<string, string> = { new: '新報修', in_progress: '處理中', done: '已完成' };
type Row = { id: string; category: string; description: string | null; photo_paths: string[] | null; urgent: boolean; status: string; admin_note: string | null; created_at: string; closed_at: string | null; units: { room_no: string; buildings: { name: string } } };

/** 報修管理（規格 4.6）：未完成優先、緊急置頂；每間房保留完整歷史。 */
export default async function RepairsPage({ searchParams }: { searchParams: Promise<{ ok?: string; all?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const db = await createClient();
  let q = db.from('repairs').select('id, category, description, photo_paths, urgent, status, admin_note, created_at, closed_at, units(room_no, buildings(name))')
    .order('urgent', { ascending: false }).order('created_at', { ascending: false }).limit(200);
  if (!sp.all) q = q.neq('status', 'done');
  const rows = ((await q).data ?? []) as unknown as Row[];
  const paths = rows.flatMap((r) => r.photo_paths ?? []);
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data } = await createAdminClient().storage.from('meter-photos').createSignedUrls(paths, 600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  return (
    <div className="flex flex-col gap-4">
      {sp.ok && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{sp.ok}</p>}
      <div className="flex gap-2">
        <a href="/repairs" className={`rounded-full px-3 py-1 text-sm ${!sp.all ? 'bg-navy-700 text-white' : 'bg-white'}`}>未完成</a>
        <a href="/repairs?all=1" className={`rounded-full px-3 py-1 text-sm ${sp.all ? 'bg-navy-700 text-white' : 'bg-white'}`}>全部（含歷史）</a>
      </div>
      {rows.length === 0 && <p className="rounded-xl bg-white p-4 text-slate-500">目前沒有報修。</p>}
      {rows.map((r) => (
        <div key={r.id} className={`flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm ${r.urgent && r.status !== 'done' ? 'border-l-4 border-red-500' : ''}`}>
          <div className="flex flex-wrap justify-between gap-2">
            <b>{r.units.buildings.name} {r.units.room_no}・{r.category}{r.urgent && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">緊急</span>}</b>
            <span className="text-sm text-slate-500">{r.created_at.slice(0, 10)}・{STATUS[r.status]}</span>
          </div>
          <p className="whitespace-pre-wrap text-slate-700">{r.description}</p>
          {(r.photo_paths ?? []).length > 0 && (
            <div className="flex gap-3 text-sm">{(r.photo_paths ?? []).map((p, i) => signed.get(p) && <a key={p} href={signed.get(p)} target="_blank" rel="noreferrer" className="text-brand-600 underline">照片 {i + 1}</a>)}</div>
          )}
          <LockForm action={updateRepair} saved={r.status !== 'new' || !!r.admin_note} saveLabel="更新" buttonClassName="rounded-lg bg-navy-700 px-4 py-2 text-white" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="repair_id" value={r.id} />
            <label className="flex flex-col gap-1"><span className="text-xs text-slate-500">狀態</span>
              <select name="status" defaultValue={r.status} className="rounded-lg border border-slate-300 p-2">
                <option value="new">新報修</option><option value="in_progress">處理中（通知租客）</option><option value="done">已完成（通知租客）</option>
              </select></label>
            <label className="flex flex-1 flex-col gap-1"><span className="text-xs text-slate-500">說明（會附在通知裡）</span>
              <input name="admin_note" defaultValue={r.admin_note ?? ''} placeholder="例如：週三下午師傅到府" className="rounded-lg border border-slate-300 p-2" /></label>
          </LockForm>
        </div>
      ))}
    </div>
  );
}
