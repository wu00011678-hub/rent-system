import { SubmitButton } from '@/app/SubmitButton';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { money, rocDate } from '@/lib/format';
import { backfillDefaults, chainLeases } from '@/core/lease-history';
import { contractUrl } from '@/lib/renewal';
import { alignLeaseStart, backfillLease, claimLease, deleteHistoryLease, updateHistoryLease } from '../actions';

const input = 'rounded-lg border border-slate-300 p-2';
const card = 'rounded-2xl bg-white p-4 shadow-sm';
const STATUS: Record<string, { label: string; cls: string }> = {
  active: { label: '生效中', cls: 'bg-emerald-100 text-emerald-800' },
  upcoming: { label: '已簽好，尚未開始', cls: 'bg-sky-100 text-sky-800' },
  ended: { label: '已結束', cls: 'bg-slate-100 text-slate-600' },
  terminated: { label: '提前終止', cls: 'bg-orange-100 text-orange-800' },
};

interface Lease {
  id: string; unit_id: string; start_date: string | null; end_date: string | null; rent: number; deposit: number | null;
  note: string | null; status: string; lease_tenants: { tenant_id: string; tenants: { name: string } | null }[];
}

/** 租客合約歷史：同一位租客的所有合約由舊到新，標出第幾次續約，並檢查前後合約有沒有接上。 */
export default async function TenantHistoryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const { ok, err } = await searchParams;
  const db = await createClient();
  const { data: tenant } = await db.from('tenants').select('id, name, unit_id, is_active, is_primary_contact, units(room_no, buildings(name))').eq('id', id).maybeSingle();
  if (!tenant) notFound();
  const unit = tenant.units as unknown as { room_no: string; buildings: { name: string } };
  const place = `${unit.buildings.name} ${unit.room_no}`;

  const leaseCols = 'id, unit_id, start_date, end_date, rent, deposit, note, status, lease_tenants(tenant_id, tenants(name))';
  const [links, { data: unitLeases }] = await Promise.all([
    db.from('lease_tenants').select('lease_id').eq('tenant_id', id),
    db.from('leases').select(leaseCols).eq('unit_id', tenant.unit_id),
  ]);
  const notReady = !!links.error;
  const mine = new Set((links.data ?? []).map((l) => l.lease_id));
  const all = (unitLeases ?? []) as unknown as Lease[];
  const chain = chainLeases(all.filter((l) => mine.has(l.id)));
  const orphans = notReady ? [] : all.filter((l) => !mine.has(l.id) && (l.lease_tenants ?? []).length === 0)
    .sort((a, b) => (a.start_date ?? '').localeCompare(b.start_date ?? ''));
  const { data: renewals } = chain.length
    ? await db.from('lease_renewals').select('new_lease_id, access_token').eq('status', 'signed').in('new_lease_id', chain.map((c) => c.lease.id))
    : { data: [] };
  const pdfOf = new Map((renewals ?? []).map((r) => [r.new_lease_id as string, r.access_token as string]));

  const first = chain[0]?.lease, last = chain[chain.length - 1]?.lease;
  const problems = chain.filter((c) => c.join.kind === 'gap' || c.join.kind === 'overlap').length;
  const def = backfillDefaults(first?.start_date ?? null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <Link href={`/units/${tenant.unit_id}`} className="text-navy-700">‹ {place}</Link>
        <span className={`rounded-full px-3 py-1 text-sm ${tenant.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200'}`}>{tenant.is_active ? '在租' : '已退租'}</span>
      </div>
      <h1 className="text-2xl font-bold text-navy-800">{tenant.name} 的合約歷史</h1>
      {err && <p className="rounded-lg bg-red-50 p-3 text-red-700">{err}</p>}
      {ok && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{ok === 'added' ? '已補登舊合約。' : ok === 'aligned' ? '已接上：開始日改成上一份合約到期隔天。' : ok === 'deleted' ? '已刪除這份合約。' : '已儲存。'}</p>}
      {notReady && <p className="rounded-lg bg-orange-50 p-3 text-orange-800">合約歷史功能尚未啟用：請先在 Supabase SQL Editor 執行 10_lease_tenants.sql。</p>}

      {chain.length > 0 && (
        <section className={`${card} grid grid-cols-2 gap-3 md:grid-cols-4`}>
          <div><div className="text-sm text-slate-500">房間</div><div className="font-bold">{place}</div></div>
          <div><div className="text-sm text-slate-500">合約份數</div><div className="font-bold">{chain.length} 份（續約 {chain.length - 1} 次）</div></div>
          <div><div className="text-sm text-slate-500">租期</div><div className="font-bold">{rocDate(first?.start_date)}～{rocDate(last?.end_date)}</div></div>
          <div><div className="text-sm text-slate-500">前後銜接</div>
            <div className={`font-bold ${problems ? 'text-orange-700' : 'text-emerald-700'}`}>{problems ? `${problems} 處沒接上` : '全部接上'}</div></div>
        </section>
      )}

      {!notReady && (
        <section className={card}>
          <details open={chain.length === 0}>
            <summary className="cursor-pointer text-lg font-bold text-navy-800">補登更早的合約（系統上線前）</summary>
            <p className="my-2 text-sm text-slate-500">日期已預先填成接在最早一份合約之前（到期日＝{first ? rocDate(def?.end) : '—'}），照紙本合約改成實際日期即可。</p>
            <form action={backfillLease} className="grid gap-3 md:grid-cols-3">
              <input type="hidden" name="tenant_id" value={id} />
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">開始日</span><input type="date" name="start_date" defaultValue={def?.start ?? ''} required className={input} /></label>
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">到期日</span><input type="date" name="end_date" defaultValue={def?.end ?? ''} required className={input} /></label>
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">月租金</span><input name="rent" inputMode="numeric" defaultValue={first?.rent ?? ''} required className={input} /></label>
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">押金</span><input name="deposit" inputMode="numeric" defaultValue={first?.deposit ?? ''} className={input} /></label>
              <label className="flex flex-col gap-1 md:col-span-2"><span className="text-sm text-slate-500">備註</span><input name="note" placeholder="補登（系統上線前的合約）" className={input} /></label>
              <div className="md:col-span-3"><SubmitButton className="rounded-xl bg-brand-500 px-5 py-3 font-bold text-white">補登這份合約</SubmitButton></div>
            </form>
          </details>
        </section>
      )}

      {!notReady && chain.length === 0 && <p className="rounded-xl bg-white p-4 text-slate-500 shadow-sm">還沒有這位租客的合約紀錄。可在上方補登，或從下方「這間房其他合約」認領。</p>}

      <ol className="flex flex-col gap-3">
        {chain.map(({ lease: l, label, join }) => {
          const st = STATUS[l.status] ?? { label: l.status, cls: 'bg-slate-100' };
          const others = (l.lease_tenants ?? []).filter((x) => x.tenant_id !== id).map((x) => x.tenants?.name).filter(Boolean);
          return (
            <li key={l.id} className="flex flex-col gap-2">
              {join.kind === 'ok' && <p className="px-2 text-sm text-emerald-700">✓ 接上一份（上一份到期隔天開始）</p>}
              {(join.kind === 'gap' || join.kind === 'overlap') && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-orange-50 p-3 text-sm text-orange-900">
                  <span>⚠ 和上一份合約{join.kind === 'gap' ? `中間空了 ${join.days} 天` : `重疊 ${join.days} 天`}。上一份到期隔天是 {rocDate(join.fixStart)}。</span>
                  <form action={alignLeaseStart}>
                    <input type="hidden" name="tenant_id" value={id} /><input type="hidden" name="lease_id" value={l.id} /><input type="hidden" name="start_date" value={join.fixStart} />
                    <SubmitButton className="rounded-lg bg-orange-600 px-3 py-2 font-medium text-white">開始日改成 {rocDate(join.fixStart)}，接上</SubmitButton>
                  </form>
                </div>
              )}
              {join.kind === 'unknown' && <p className="px-2 text-sm text-orange-700">⚠ 日期不完整，無法確認有沒有接上</p>}
              <div className={card}>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold text-navy-800">{label}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${st.cls}`}>{st.label}</span>
                  {others.length > 0 && <span className="text-sm text-slate-500">共同承租：{others.join('、')}</span>}
                  {pdfOf.has(l.id) && <a href={contractUrl(pdfOf.get(l.id)!)} target="_blank" rel="noreferrer" className="text-sm font-medium text-navy-700 underline">線上續約 PDF</a>}
                </div>
                <form action={updateHistoryLease} className="grid gap-3 md:grid-cols-5">
                  <input type="hidden" name="tenant_id" value={id} /><input type="hidden" name="lease_id" value={l.id} />
                  <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">開始日</span><input type="date" name="start_date" defaultValue={l.start_date ?? ''} required className={input} /></label>
                  <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">到期日</span><input type="date" name="end_date" defaultValue={l.end_date ?? ''} required className={input} /></label>
                  <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">月租金</span><input name="rent" inputMode="numeric" defaultValue={l.rent} required className={input} /></label>
                  <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">押金</span><input name="deposit" inputMode="numeric" defaultValue={l.deposit ?? ''} className={input} /></label>
                  <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">備註</span><input name="note" defaultValue={l.note ?? ''} className={input} /></label>
                  <div className="flex flex-wrap items-center gap-3 md:col-span-5">
                    <SubmitButton className="rounded-xl bg-navy-700 px-4 py-2 font-medium text-white">儲存更正</SubmitButton>
                    <span className="text-sm text-slate-500">{money(l.rent)} 元／月</span>
                  </div>
                </form>
                {(l.status === 'ended' || l.status === 'terminated') && (
                  <details className="mt-2 text-sm"><summary className="cursor-pointer text-red-700">刪除這份（補登錯了才用）</summary>
                    <form action={deleteHistoryLease} className="mt-2">
                      <input type="hidden" name="tenant_id" value={id} /><input type="hidden" name="lease_id" value={l.id} />
                      <SubmitButton className="rounded-lg bg-red-600 px-3 py-2 font-medium text-white">確定刪除 {rocDate(l.start_date)}～{rocDate(l.end_date)} 這份合約</SubmitButton>
                    </form></details>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {orphans.length > 0 && (
        <section className={card}>
          <h2 className="mb-1 text-lg font-bold text-navy-800">這間房其他合約（還沒對應到租客）</h2>
          <p className="mb-3 text-sm text-slate-500">系統無法判斷這些舊合約是誰的。如果是 {tenant.name} 的，按「是 {tenant.name} 的」加進上方歷史。</p>
          <ul className="flex flex-col gap-2">
            {orphans.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2 text-sm">
                <span>{rocDate(l.start_date)}～{rocDate(l.end_date)}・{money(l.rent)} 元・{STATUS[l.status]?.label ?? l.status}{l.note ? `・${l.note}` : ''}</span>
                <form action={claimLease}><input type="hidden" name="tenant_id" value={id} /><input type="hidden" name="lease_id" value={l.id} />
                  <SubmitButton className="rounded-lg border border-navy-700 px-3 py-2 text-navy-700">是 {tenant.name} 的</SubmitButton></form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
