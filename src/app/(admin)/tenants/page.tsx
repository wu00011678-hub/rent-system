import Link from 'next/link';
import { compareRoom, getBuildings, getUnits, type TenantRow, type UnitRow } from '@/lib/data';
import { setPhoneLast4, setPrimaryContact, unbindLine } from '../actions';

const FILTERS: Record<string, { label: string; fn: (t: TenantRow) => boolean }> = {
  no_phone: { label: '未填手機後四碼', fn: (t) => t.is_active && !t.phone_last4 },
  unbound: { label: '主要聯絡人未綁定', fn: (t) => t.is_active && t.is_primary_contact && !t.line_user_id },
  blocked: { label: '無法推播', fn: (t) => t.is_active && t.line_status === 'blocked' },
  stale: { label: '已退租待清除', fn: (t) => !t.is_active && !!(t.phone_last4 || t.line_user_id) },
};

/** 租客管理：手機後四碼由管理員在此手動輸入（規格 4.1、4.7）。 */
export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { f } = await searchParams;
  const filter = f ? FILTERS[f] : undefined;
  const [buildings, units] = await Promise.all([getBuildings(), getUnits()]);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-slate-500">點租客姓名可修改姓名、辦理退租、新增租客或建立新合約。</p>
      <div className="flex flex-wrap gap-2">
        <Link href="/tenants" className={`rounded-full px-3 py-1 text-sm ${!filter ? 'bg-navy-700 text-white' : 'bg-white'}`}>全部</Link>
        {Object.entries(FILTERS).map(([k, v]) => (
          <Link key={k} href={`/tenants?f=${k}`} className={`rounded-full px-3 py-1 text-sm ${f === k ? 'bg-navy-700 text-white' : 'bg-white'}`}>{v.label}</Link>
        ))}
      </div>
      {buildings.map((b) => {
        const rows: [UnitRow, TenantRow][] = units
          .filter((u) => u.building_id === b.id)
          .sort((x, y) => compareRoom(x.room_no, y.room_no))
          .flatMap((u) => u.tenants.filter((t) => (filter ? filter.fn(t) : t.is_active)).map((t) => [u, t] as [UnitRow, TenantRow]));
        const vacant = filter ? [] : units.filter((u) => u.building_id === b.id && !u.tenants.some((t) => t.is_active)).sort((x, y) => compareRoom(x.room_no, y.room_no));
        if (rows.length === 0 && vacant.length === 0) return null;
        return (
          <section key={b.id} className="rounded-2xl bg-white p-3 shadow-sm">
            <h2 className="mb-2 px-1 text-lg font-bold text-navy-800">{b.name}</h2>
            <ul className="divide-y divide-slate-100">
              {rows.map(([u, t]) => (
                <li key={t.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-32 flex-1">
                    <Link href={`/units/${u.id}`} className="font-medium text-navy-800 underline decoration-slate-300 underline-offset-4">{u.room_no} {t.name}{t.is_manager_resident && '(管)'} ›</Link>
                    <div className="text-xs text-slate-500">
                      {t.is_primary_contact ? '主要聯絡人' : '共同承租人'}・
                      {t.line_user_id ? (t.line_status === 'blocked' ? <span className="text-red-600">LINE 已封鎖</span> : <span className="text-emerald-700">LINE 已綁定</span>) : '未綁定 LINE'}
                      {!t.is_active && '・已退租'}
                    </div>
                  </div>
                  <form action={setPhoneLast4} className="flex items-center gap-2">
                    <input type="hidden" name="tenant_id" value={t.id} />
                    <input name="phone_last4" defaultValue={t.phone_last4 ?? ''} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="後四碼"
                      aria-label={`${u.room_no} ${t.name} 手機後四碼`} className="w-24 rounded-lg border border-slate-300 p-2 text-center text-lg tracking-widest" />
                    <button className="rounded-lg bg-navy-700 px-3 py-2 text-white">儲存</button>
                  </form>
                  {!t.is_primary_contact && t.is_active && (
                    <form action={setPrimaryContact}>
                      <input type="hidden" name="tenant_id" value={t.id} /><input type="hidden" name="unit_id" value={u.id} />
                      <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm">設為主要聯絡人</button>
                    </form>
                  )}
                  {t.line_user_id && (
                    <form action={unbindLine}>
                      <input type="hidden" name="tenant_id" value={t.id} />
                      <button className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700">解除 LINE 綁定</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            {vacant.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm">
                <span className="text-slate-500">空房：</span>
                {vacant.map((u) => <Link key={u.id} href={`/units/${u.id}`} className="rounded-full bg-slate-100 px-3 py-1">{u.room_no}（新增租客）</Link>)}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
