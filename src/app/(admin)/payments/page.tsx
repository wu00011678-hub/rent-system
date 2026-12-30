import { SubmitButton } from '@/app/SubmitButton';
import { requireAdmin } from '@/lib/auth';
import { money, rocDate, rocPeriod, STATUS_LABEL } from '@/lib/format';
import { taipeiToday } from '@/core/dates';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { paidDate, PAID_ON_MAX_DAYS } from '@/core/paid-on';
import { addDays, deferralState } from '@/core/late';
import { frequentLateUnits } from '@/lib/late';
import { DeferBadge, DeferForm, LateBadge } from '../DeferForm';
import { confirmPayment, markPeriodPaid, rejectPayment } from './actions';

type BillRow = {
  id: string; unit_id: string; period: string; total: number; paid_amount: number; status: string; deferred_until?: string | null;
  units: { room_no: string; buildings: { name: string }; tenants: { name: string; is_active: boolean }[] };
  payments: { id: string; amount: number; proof_path: string | null; proof_text: string | null; submitted_at: string; confirmed_at: string | null; paid_on?: string | null }[];
};

/** 核對收款：先列「已回報待核對」，再列未繳／短繳（可直接登記現金或未回報的匯款）。 */
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const db = await createClient();
  const [{ data }, late] = await Promise.all([db.from('bills')
    .select('*, units(room_no, buildings(name), tenants(name, is_active)), payments(*)')
    .in('status', ['submitted', 'issued', 'partial']).order('period', { ascending: false }), frequentLateUnits(db)]);
  const bills = (data ?? []) as unknown as BillRow[];
  const paths = bills.flatMap((b) => b.payments.map((p) => p.proof_path)).filter((p): p is string => !!p);
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data: s } = await createAdminClient().storage.from('payment-proofs').createSignedUrls(paths, 600);
    for (const x of s ?? []) if (x.path && x.signedUrl) signed.set(x.path, x.signedUrl);
  }
  const submitted = bills.filter((b) => b.status === 'submitted');
  const today = taipeiToday();
  const deferred = bills.filter((b) => deferralState(b, today)).sort((a, b) => a.deferred_until!.localeCompare(b.deferred_until!));
  const unpaid = bills.filter((b) => b.status !== 'submitted' && !deferralState(b, today));
  const byPeriod = new Map<string, BillRow[]>();
  for (const b of bills) if (!deferralState(b, today)) byPeriod.set(b.period, [...(byPeriod.get(b.period) ?? []), b]);
  const periods = [...byPeriod.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const label = (b: BillRow) => `${b.units.buildings.name} ${b.units.room_no} ${b.units.tenants.filter((t) => t.is_active).map((t) => t.name).join('/')}`;

  /** 待核對時：租客最後一次上傳的那筆。 */
  const latest = (b: BillRow) => b.status !== 'submitted' ? undefined : b.payments.filter((p) => !p.confirmed_at).sort((x, y) => x.submitted_at.localeCompare(y.submitted_at)).at(-1);

  const card = (b: BillRow) => (
    <li key={b.id} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2"><b>{label(b)}</b><DeferBadge bill={b} /><LateBadge months={late.get(b.unit_id)} /></span>
        <span>{rocPeriod(b.period)}・應繳 <b>{money(b.total)}</b>{b.paid_amount > 0 && `・已收 ${money(b.paid_amount)}`}・{STATUS_LABEL[b.status]}</span>
      </div>
      {b.payments.filter((p) => !p.confirmed_at).map((p) => (
        <div key={p.id} className="rounded-lg bg-orange-50 p-2 text-sm">
          {rocDate(paidDate(p))} 匯款 {money(p.amount)} 元
          {paidDate(p) !== taipeiToday(new Date(p.submitted_at)) && <span className="ml-1 text-slate-500">（{rocDate(taipeiToday(new Date(p.submitted_at)))} 上傳）</span>}
          {p.proof_path && signed.get(p.proof_path) && <a href={signed.get(p.proof_path)} target="_blank" rel="noreferrer" className="ml-2 text-brand-600 underline">看截圖</a>}
          {p.proof_text && <pre className="mt-1 whitespace-pre-wrap font-sans text-slate-600">{p.proof_text}</pre>}
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <form action={confirmPayment} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="bill_id" value={b.id} />
          <label className="flex flex-col gap-1"><span className="text-xs text-slate-500">實收金額</span>
            <input name="received" inputMode="numeric" required defaultValue={((latest(b) ?? b.payments.find((p) => !p.confirmed_at))?.amount ?? b.total - b.paid_amount)}
              className="w-32 rounded-lg border border-slate-300 p-2 text-right" /></label>
          <label className="flex flex-col gap-1"><span className="text-xs text-slate-500">匯款日期{latest(b) ? '' : '（選填）'}</span>
            <input type="date" name="paid_on" defaultValue={latest(b) ? paidDate(latest(b)!) : ''} min={addDays(today, -PAID_ON_MAX_DAYS)} max={today}
              className="rounded-lg border border-slate-300 p-2" /></label>
          <SubmitButton className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white">已收款</SubmitButton>
        </form>
        {b.status === 'submitted' && (
          <form action={rejectPayment}><input type="hidden" name="bill_id" value={b.id} />
            <SubmitButton className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700">證明有誤，退回</SubmitButton></form>
        )}
      </div>
      <DeferForm bill={b} back="/payments" />
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      {sp.ok && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{sp.ok}</p>}
      {sp.err && <p className="rounded-lg bg-red-50 p-3 text-red-700">{sp.err}</p>}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-lg font-bold text-navy-800">待核對（{submitted.length}）</h2>
        <p className="mb-3 text-sm text-slate-500">租客已上傳匯款證明。對存摺時，金額或匯款日期不對就直接改，再按「已收款」；金額不同時，差額會自動帶入下個月。</p>
        {submitted.length ? <ul className="flex flex-col gap-3">{submitted.map(card)}</ul> : <p className="text-slate-500">目前沒有待核對的匯款。</p>}
      </section>
      {deferred.length > 0 && (
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="mb-1 text-lg font-bold text-navy-800">延後繳（{deferred.length}）</h2>
          <p className="mb-3 text-sm text-slate-500">已約好日期的帳單，和一般未繳分開。約定日前不催繳，但當月還沒上傳電表的仍會提醒上傳；到了約定日還沒繳，系統會提醒租客並列入您的每晚摘要。租客看不到這個標註。</p>
          <ul className="flex flex-col gap-3">{deferred.map(card)}</ul>
        </section>
      )}
      {periods.length > 0 && (
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="mb-1 text-lg font-bold text-navy-800">整月標為已收款</h2>
          <p className="mb-3 text-sm text-slate-500">適用於已經全部收齊的月份（例如匯入的歷史資料）。該月所有未繳、短繳、待核對的帳單都會改成全額已收款；延後繳的不會動。</p>
          <div className="flex flex-col gap-3">
            {periods.map(([p, xs]) => (
              <form key={p} action={markPeriodPaid} className="flex flex-wrap items-center gap-3 rounded-xl bg-navy-50 p-3">
                <input type="hidden" name="period" value={p} />
                <span className="font-medium">{rocPeriod(p)}：{xs.length} 筆，共 {money(xs.reduce((a, b) => a + b.total - b.paid_amount, 0))} 元</span>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required className="size-5" />我確認這 {xs.length} 筆都已全額收到</label>
                <SubmitButton className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white">全部標為已收款</SubmitButton>
              </form>
            ))}
          </div>
        </section>
      )}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-lg font-bold text-navy-800">未繳／短繳（{unpaid.length}）</h2>
        <p className="mb-3 text-sm text-slate-500">收到現金或沒有回報的匯款時，也可以在這裡直接登記。填上匯款日期，報表就會用那一天。</p>
        {unpaid.length ? <ul className="flex flex-col gap-3">{unpaid.map(card)}</ul> : <p className="text-slate-500">沒有未繳帳單。</p>}
      </section>
    </div>
  );
}
