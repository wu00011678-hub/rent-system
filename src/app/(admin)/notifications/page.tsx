import { requireAdmin } from '@/lib/auth';
import { runDaily } from '@/lib/daily';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const KIND: Record<string, string> = {
  rent_10: '10 日帳單', rent_15: '15 日催繳', rent_22: '22 日催繳', rent_deferred: '約定日提醒', meter_deferred: '電表提醒（延後繳）', lease_45: '合約 45 天', lease_30: '合約 30 天', water_1: '水表提醒', water_8: '水表再提醒',
  admin_digest: '管理摘要', viewer_digest: '檢視者摘要', admin_task: '提醒事項', admin_payment: '匯款證明通知',
};
const REASON: Record<string, string> = { no_line_bound: '未綁定 LINE', blocked: '已封鎖', paused: '暫停提醒', no_bank_account: '該棟未填收款帳戶' };
const STATUS: Record<string, string> = { sent: '已發送', failed: '失敗', deferred: '待人工發送', pending: '發送中' };

/** 通知：今天排程預覽（不會發送）＋近 30 天通知紀錄（規格 4.7）。 */
export default async function NotificationsPage() {
  await requireAdmin();
  const preview = await runDaily(true);
  const db = await createClient();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const { data: logs } = await db.from('notifications_log')
    .select('id, kind, status, scheduled_for, sent_at, error, priority, target').gte('scheduled_for', since).order('scheduled_for', { ascending: false }).limit(200);
  const { data: tenants } = await db.from('tenants').select('id, name, units(room_no, buildings(name))');
  const who = new Map((tenants ?? []).map((t) => { const u = t.units as unknown as { room_no: string; buildings: { name: string } }; return [t.id, `${u.buildings.name} ${u.room_no} ${t.name}`]; }));

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold text-navy-800">今天（{preview.today}）排程預覽</h2>
        <p className="mb-3 text-sm text-slate-500">每天台灣 10:00 自動執行。這裡只是預覽，不會真的發送。</p>
        <ul className="mb-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
          <li className="rounded-lg bg-navy-50 p-2">要建立的帳單：<b>{preview.billsToCreate}</b> 張</li>
          <li className="rounded-lg bg-navy-50 p-2">會發送：<b>{preview.preview.length}</b> 則</li>
          <li className="rounded-lg bg-navy-50 p-2">超額延後：<b>{preview.deferred}</b> 則</li>
          <li className="rounded-lg bg-navy-50 p-2">本月已用：<b>{preview.used}</b>／200 則</li>
        </ul>
        {preview.preview.length === 0 && <p className="text-slate-500">今天不是提醒日，或沒有符合條件的租客，不會發送任何通知。</p>}
        <div className="flex flex-col gap-3">
          {preview.preview.map((m, i) => (
            <details key={i} className="rounded-xl border border-slate-200 p-3">
              <summary className="cursor-pointer"><b>{m.room}</b>・{m.kinds.map((k) => KIND[k] ?? k).join('＋')}</summary>
              <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-sans text-sm">{m.text}</pre>
            </details>
          ))}
        </div>
        {preview.skippedRooms.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-1 font-medium text-orange-700">今天應通知但無法推播（請改用其他方式聯絡）</h3>
            <ul className="text-sm text-slate-600">
              {preview.skippedRooms.map((s, i) => <li key={i}>{s.room}・{KIND[s.kind] ?? s.kind}・{REASON[s.reason] ?? s.reason}</li>)}
            </ul>
          </div>
        )}
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-bold text-navy-800">近 30 天通知紀錄</h2>
        {(logs ?? []).length === 0 ? <p className="text-slate-500">還沒有發送紀錄。</p> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {(logs ?? []).map((l) => (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{l.scheduled_for}・{who.get(l.target) ?? l.target}・{KIND[l.kind] ?? l.kind}</span>
                <span className={l.status === 'sent' ? 'text-emerald-700' : l.status === 'failed' ? 'text-red-700' : 'text-orange-700'}>{STATUS[l.status] ?? l.status}{l.error && `（${l.error.slice(0, 60)}）`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
