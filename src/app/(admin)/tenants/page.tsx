import { SubmitButton } from '@/app/SubmitButton';
import Link from 'next/link';
import { compareRoom, getBuildings, getUnits, type TenantRow, type UnitRow } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { frequentLateUnits } from '@/lib/late';
import { LateBadge } from '../DeferForm';
import { setPhoneLast4 } from '../actions';

const FILTERS: Record<string, { label: string; fn: (t: TenantRow) => boolean }> = {
  no_phone: { label: '未填手機後四碼', fn: (t) => t.is_active && !t.phone_last4 },
  unbound: { label: '主要聯絡人未綁定', fn: (t) => t.is_active && t.is_primary_contact && !t.line_user_id },
  blocked: { label: '無法推播', fn: (t) => t.is_active && t.line_status === 'blocked' },
  stale: { label: '已退租待清除', fn: (t) => !t.is_active && !!(t.phone_last4 || t.line_user_id) },
};

function lineBadge(t: TenantRow) {
  if (!t.line_user_id) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">未綁定 LINE</span>;
  if (t.line_status === 'blocked') return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">LINE 已封鎖</span>;
  return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">LINE 已綁定</span>;
}

/** 租客總表：一間房一張卡片，同房租客列在一起（規格 4.7）。 */
export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { f } = await searchParams;
  const filter = f ? FILTERS[f] : undefined;
  const [buildings, units, late] = await Promise.all([getBuildings(), getUnits(), frequentLateUnits(await createClient())]);
  const shown = (u: UnitRow) => u.tenants.filter((t) => (filter ? filter.fn(t) : t.is_active))
    .sort((a, b) => Number(b.is_primary_contact) - Number(a.is_primary_contact));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-slate-500">一間房一張卡片。點房號進入房間管理：改姓名、退租、新租客、合約。點租客姓名看這位租客的合約歷史。</p>
      <div className="flex flex-wrap gap-2">
        <Link href="/tenants" className={`rounded-full px-3 py-1 text-sm ${!filter ? 'bg-navy-700 text-white' : 'bg-white'}`}>全部</Link>
        {Object.entries(FILTERS).map(([k, v]) => (
          <Link key={k} href={`/tenants?f=${k}`} className={`rounded-full px-3 py-1 text-sm ${f === k ? 'bg-navy-700 text-white' : 'bg-white'}`}>{v.label}</Link>
        ))}
      </div>
      {buildings.map((b) => {
        const rooms = units.filter((u) => u.building_id === b.id).sort((x, y) => compareRoom(x.room_no, y.room_no))
          .map((u) => ({ u, list: shown(u) }))
          .filter(({ u, list }) => list.length > 0 || (!filter && !u.tenants.some((t) => t.is_active)));
        if (rooms.length === 0) return null;
        return (
          <section key={b.id}>
            <h2 className="mb-2 px-1 text-lg font-bold text-navy-800">{b.name}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {rooms.map(({ u, list }) => (
                <div key={u.id} className="rounded-2xl bg-white p-3 shadow-sm">
                  <Link href={`/units/${u.id}`} className="mb-2 flex items-center justify-between rounded-lg bg-navy-50 px-3 py-2">
                    <span className="text-lg font-bold text-navy-800">{u.room_no} {u.tenants.some((t) => t.is_active) && <LateBadge months={late.get(u.id)} />}</span>
                    <span className="text-sm text-navy-700">{list.length === 0 ? '空房・新增租客 ›' : `${list.length} 位租客・管理 ›`}</span>
                  </Link>
                  <ul className="divide-y divide-slate-100">
                    {list.map((t) => (
                      <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                        <div className="min-w-28 flex-1">
                          <div className="font-medium"><Link href={`/tenants/${t.id}`} className="text-navy-800 underline decoration-slate-300 underline-offset-4">{t.name}</Link>{t.is_manager_resident && '(管)'}{!t.is_active && <span className="ml-1 text-sm text-slate-500">（已退租）</span>}</div>
                          <div className="flex flex-wrap gap-1 pt-1">
                            {t.is_active && <span className="rounded-full bg-navy-100 px-2 py-0.5 text-xs text-navy-700">{t.is_primary_contact ? '主要聯絡人' : '共同承租人'}</span>}
                            {lineBadge(t)}
                          </div>
                        </div>
                        {t.is_active && (
                          <form action={setPhoneLast4} className="flex items-center gap-2">
                            <input type="hidden" name="tenant_id" value={t.id} />
                            <input name="phone_last4" defaultValue={t.phone_last4 ?? ''} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="後四碼"
                              aria-label={`${u.room_no} ${t.name} 手機後四碼`} className="w-24 rounded-lg border border-slate-300 p-2 text-center text-lg tracking-widest" />
                            <SubmitButton className="rounded-lg bg-navy-700 px-3 py-2 text-white">儲存</SubmitButton>
                          </form>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
