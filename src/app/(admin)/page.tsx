import Link from 'next/link';
import { getBills, getBuildings, getUnits } from '@/lib/data';
import { currentPeriod, isPeriod, money, rocPeriod } from '@/lib/format';
import { taipeiToday } from '@/core/dates';
import { deferralState } from '@/core/late';
import { frequentLateUnits } from '@/lib/late';
import { PeriodPicker } from './PeriodPicker';
import { createClient } from '@/lib/supabase/server';

type SP = Promise<{ period?: string; b?: string }>;

export default async function Overview({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const period = isPeriod(sp.period) ? sp.period : currentPeriod();
  const [buildings, units, bills] = await Promise.all([getBuildings(), getUnits(), getBills(period)]);
  const db = await createClient();
  const today = taipeiToday();
  const [{ data: waterRate }, { data: openBills }, late] = await Promise.all([
    db.from('settings').select('value').eq('key', 'water_rate').maybeSingle(),
    db.from('bills').select('*').in('status', ['draft', 'issued', 'partial']),
    frequentLateUnits(db, today),
  ]);

  const unitBuilding = new Map(units.map((u) => [u.id, u.building_id]));
  const inScope = (unitId: string) => !sp.b || unitBuilding.get(unitId) === sp.b;
  const scoped = bills.filter((b) => inScope(b.unit_id));
  const sum = (xs: typeof scoped) => xs.reduce((a, b) => a + b.total, 0);
  const group = {
    paid: scoped.filter((b) => b.status === 'paid'),
    submitted: scoped.filter((b) => b.status === 'submitted'),
    unpaid: scoped.filter((b) => (b.status === 'issued' || b.status === 'partial') && !deferralState(b, today)),
    draft: scoped.filter((b) => b.status === 'draft' && !deferralState(b, today)),
    deferred: scoped.filter((b) => deferralState(b, today)),
  };

  // 待辦清單（規格 4.7）
  const tenants = units.filter((u) => inScope(u.id)).flatMap((u) => u.tenants.map((t) => ({ ...t, unit: u })));
  const noPhone = tenants.filter((t) => t.is_active && !t.phone_last4);
  const staleBinding = tenants.filter((t) => !t.is_active && (t.phone_last4 || t.line_user_id));
  const blocked = tenants.filter((t) => t.is_active && t.line_status === 'blocked');
  const unbound = tenants.filter((t) => t.is_active && t.is_primary_contact && !t.line_user_id);
  const deferralDue = (openBills ?? []).filter((b) => inScope(b.unit_id) && deferralState(b, today) === 'due');
  const lateUnits = units.filter((u) => inScope(u.id) && late.has(u.id) && u.tenants.some((t) => t.is_active));
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]));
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
      <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {card('已繳', group.paid, 'border-emerald-500')}
        {card('待核對', group.submitted, 'border-brand-500')}
        {card('未繳／短繳', group.unpaid, 'border-red-500')}
        {card('延後繳', group.deferred, 'border-sky-500')}
        {card('待度數', group.draft, 'border-slate-400')}
      </section>
      {scoped.length === 0 && <p className="rounded-xl bg-white p-4 text-slate-500">這個月份還沒有帳單。</p>}
      {lateUnits.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-bold text-amber-900">經常遲繳的租客（{lateUnits.length} 間）</h2>
          <p className="mb-2 text-sm text-amber-900">近 6 個月有 3 次以上超過 15 日才繳。建議每月 10 日前先問好哪一天能繳，再到「收款」設延後繳。租客看不到這裡。</p>
          <ul className="flex flex-col gap-1">
            {lateUnits.map((u) => (
              <li key={u.id}><Link href={`/units/${u.id}`} className="flex flex-wrap justify-between gap-x-3 rounded-lg bg-white px-3 py-2">
                <b>{buildingName.get(u.building_id)} {u.room_no} {u.tenants.filter((t) => t.is_active).map((t) => t.name).join('/')}</b>
                <span className="text-sm text-slate-600">遲繳 {late.get(u.id)!.length} 次：{late.get(u.id)!.map(rocPeriod).join('、')}</span>
              </Link></li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2 className="mb-2 font-bold text-navy-800">待辦</h2>
        <ul className="flex flex-col gap-2">
          {todo('待核對的匯款', group.submitted.length, '/payments')}
          {todo('約定日期已到、還沒繳', deferralDue.length, '/payments')}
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
