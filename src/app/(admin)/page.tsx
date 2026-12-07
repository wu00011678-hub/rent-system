import Link from 'next/link';
import { getBills, getBuildings, getUnits } from '@/lib/data';
import { currentPeriod, isPeriod, money } from '@/lib/format';
import { PeriodPicker } from './PeriodPicker';
import { createClient } from '@/lib/supabase/server';

type SP = Promise<{ period?: string; b?: string }>;

export default async function Overview({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const period = isPeriod(sp.period) ? sp.period : currentPeriod();
  const [buildings, units, bills] = await Promise.all([getBuildings(), getUnits(), getBills(period)]);
  const db = await createClient();
  const { data: waterRate } = await db.from('settings').select('value').eq('key', 'water_rate').maybeSingle();

  const unitBuilding = new Map(units.map((u) => [u.id, u.building_id]));
  const inScope = (unitId: string) => !sp.b || unitBuilding.get(unitId) === sp.b;
  const scoped = bills.filter((b) => inScope(b.unit_id));
  const sum = (xs: typeof scoped) => xs.reduce((a, b) => a + b.total, 0);
  const group = {
    paid: scoped.filter((b) => b.status === 'paid'),
    submitted: scoped.filter((b) => b.status === 'submitted'),
    unpaid: scoped.filter((b) => b.status === 'issued' || b.status === 'partial'),
    draft: scoped.filter((b) => b.status === 'draft'),
  };

  // 待辦清單（規格 4.7）
  const tenants = units.filter((u) => inScope(u.id)).flatMap((u) => u.tenants.map((t) => ({ ...t, unit: u })));
  const noPhone = tenants.filter((t) => t.is_active && !t.phone_last4);
  const staleBinding = tenants.filter((t) => !t.is_active && (t.phone_last4 || t.line_user_id));
  const blocked = tenants.filter((t) => t.is_active && t.line_status === 'blocked');
  const unbound = tenants.filter((t) => t.is_active && t.is_primary_contact && !t.line_user_id);
  const noBank = buildings.filter((b) => (!sp.b || b.id === sp.b) && !b.bank_account);
  const hasShop = units.some((u) => u.type === 'shop');

  const card = (label: string, xs: typeof scoped, color: string) => (
    <div className={`rounded-2xl bg-white p-4 shadow-sm border-l-4 ${color}`}>
      <div className="text-sm text-slate-500">{label}</div>
      <div className="text-2xl font-bold">{xs.length} 筆</div>
      <div className="text-slate-600">{money(sum(xs))} 元</div>
    </div>
  );
  const todo = (label: string, n: number, href: string) =>
    n > 0 && <li><Link href={href} className="flex justify-between rounded-xl bg-white p-4 shadow-sm"><span>{label}</span><span className="font-bold text-brand-600">{n}</span></Link></li>;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker path="/" period={period} extra={{ b: sp.b }} />
        <div className="flex flex-wrap gap-2">
          <Link href={`/?period=${period}`} className={`rounded-full px-3 py-1 text-sm ${!sp.b ? 'bg-navy-700 text-white' : 'bg-white'}`}>全部</Link>
          {buildings.map((b) => (
            <Link key={b.id} href={`/?period=${period}&b=${b.id}`} className={`rounded-full px-3 py-1 text-sm ${sp.b === b.id ? 'bg-navy-700 text-white' : 'bg-white'}`}>{b.name}</Link>
          ))}
        </div>
      </div>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {card('已繳', group.paid, 'border-emerald-500')}
        {card('待核對', group.submitted, 'border-brand-500')}
        {card('未繳／短繳', group.unpaid, 'border-red-500')}
        {card('待度數', group.draft, 'border-slate-400')}
      </section>
      {scoped.length === 0 && <p className="rounded-xl bg-white p-4 text-slate-500">這個月份還沒有帳單。</p>}
      <section>
        <h2 className="mb-2 font-bold text-navy-800">待辦</h2>
        <ul className="flex flex-col gap-2">
          {todo('待核對的匯款', group.submitted.length, `/bills?period=${period}`)}
          {todo('尚未填收款帳戶的棟別（不會發帳單通知）', noBank.length, '/buildings')}
          {todo('尚未填手機後四碼（無法綁定 LINE）', noPhone.length, '/tenants?f=no_phone')}
          {todo('主要聯絡人尚未綁定 LINE', unbound.length, '/tenants?f=unbound')}
          {todo('無法推播（封鎖或取消好友）', blocked.length, '/tenants?f=blocked')}
          {todo('已退租仍保有手機後四碼或 LINE 綁定', staleBinding.length, '/tenants?f=stale')}
          {todo('店面水費單價尚未設定', hasShop && waterRate?.value == null ? 1 : 0, '/settings')}
        </ul>
      </section>
    </div>
  );
}
