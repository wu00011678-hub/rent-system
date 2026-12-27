import Link from 'next/link';
import { activeLease, compareRoom, getBills, getBuildings, getUnits } from '@/lib/data';
import { currentPeriod, isPeriod, money, rocDate, rocPeriod, STATUS_LABEL } from '@/lib/format';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { paymentMarks } from '@/lib/payment-dates';
import { deferralState } from '@/core/late';
import { taipeiToday } from '@/core/dates';
import { earlierUnpaid, frequentLateUnits } from '@/lib/late';
import { DeferBadge, DeferForm, LateBadge } from '../DeferForm';
import { PeriodPicker } from '../PeriodPicker';
import { PhotosZipButton } from './PhotosZipButton';

/** 本月各帳單的匯款回報：日期（對存摺用）＋截圖簽章網址（10 分鐘；已繳清的也看得到）。 */
async function proofLinks(billIds: string[]) {
  const db = createAdminClient();
  const marks = await paymentMarks(db, billIds);
  const paths = [...marks.values()].flat().map((m) => m.proof_path).filter((p): p is string => !!p);
  const url = new Map<string, string>();
  if (paths.length) {
    const { data: s } = await db.storage.from('payment-proofs').createSignedUrls(paths, 600);
    for (const x of s ?? []) if (x.path && x.signedUrl) url.set(x.path, x.signedUrl);
  }
  const out = new Map<string, { date: string; url?: string }[]>();
  for (const [id, ms] of marks) out.set(id, ms.map((m) => ({ date: m.date, url: m.proof_path ? url.get(m.proof_path) : undefined })));
  return out;
}

const STATUS_COLOR: Record<string, string> = {
  paid: 'bg-emerald-100 text-emerald-800', submitted: 'bg-orange-100 text-orange-800',
  issued: 'bg-red-100 text-red-800', partial: 'bg-red-100 text-red-800', draft: 'bg-slate-100 text-slate-600',
};

/** 月度總表：版面比照現有 Excel（規格 4.7、4.8）。 */
export default async function BillsPage({ searchParams }: { searchParams: Promise<{ period?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const period = isPeriod(sp.period) ? sp.period : currentPeriod();
  const [buildings, units, bills] = await Promise.all([getBuildings(), getUnits(), getBills(period)]);
  const billByUnit = new Map(bills.map((b) => [b.unit_id, b]));
  const db = await createClient();
  const today = taipeiToday();
  const [proofs, late, earlier] = await Promise.all([proofLinks(bills.map((b) => b.id)), frequentLateUnits(db), earlierUnpaid(db, period)]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker path="/bills" period={period} />
        <div className="flex flex-wrap items-start gap-2">
          <PhotosZipButton period={period} label={rocPeriod(period)} />
          <a href={`/api/export/monthly?period=${period}`} className="rounded-xl bg-brand-500 px-4 py-2 font-bold text-white">匯出 {rocPeriod(period)} .xlsx</a>
        </div>
      </div>
      {sp.ok && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{sp.ok}</p>}
      {sp.err && <p className="rounded-lg bg-red-50 p-3 text-red-700">{sp.err}</p>}
      {buildings.map((b) => {
        const rows = units.filter((u) => u.building_id === b.id).sort((x, y) => compareRoom(x.room_no, y.room_no));
        const rentSum = rows.reduce((a, u) => a + (billByUnit.get(u.id)?.rent ?? 0), 0);
        const totalSum = rows.reduce((a, u) => a + (billByUnit.get(u.id)?.total ?? 0), 0);
        return (
          <section key={b.id} className="rounded-2xl bg-white p-3 shadow-sm">
            <div className="mb-2 flex flex-wrap items-start justify-between gap-2 px-1">
              <h2 className="text-lg font-bold text-navy-800">{rocPeriod(period)}{b.name}租金明細</h2>
              <PhotosZipButton period={period} label={rocPeriod(period)} building={{ id: b.id, name: b.name }} small />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-sm">
                <thead className="bg-navy-50 text-left text-navy-700">
                  <tr>
                    {['姓名', '合約開始日', '合約到期日', '租金', '上期度數', '本期度數', '電費', '上次未繳', '應繳總額', '狀態', '備註', '補助'].map((h) => (
                      <th key={h} className="whitespace-nowrap px-2 py-2 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((u) => {
                    const bill = billByUnit.get(u.id);
                    const deferred = !!bill && !!deferralState(bill, today);
                    const lease = activeLease(u.leases);
                    const names = u.tenants.filter((t) => t.is_active).map((t) => t.name).join('/');
                    const manager = u.tenants.some((t) => t.is_active && t.is_manager_resident);
                    const subsidy = u.tenants.some((t) => t.is_active && t.has_subsidy);
                    return (
                      <tr key={u.id} className={`border-t border-slate-100 ${deferred ? 'bg-red-50' : ''}`}>
                        <td className="whitespace-nowrap px-2 py-2 font-medium">{u.room_no === '店面' ? '' : u.room_no}{names || <span className="text-slate-400">（空房）</span>}{manager && '(管)'}{names && late.has(u.id) && <div><LateBadge months={late.get(u.id)} /></div>}</td>
                        <td className="px-2 py-2">{rocDate(lease?.start_date)}</td>
                        <td className="px-2 py-2">{rocDate(lease?.end_date)}</td>
                        <td className="px-2 py-2 text-right">{bill ? money(bill.rent) : ''}</td>
                        <td className="px-2 py-2 text-right">{bill?.prev_reading ?? ''}</td>
                        <td className="px-2 py-2 text-right">{bill?.curr_reading ?? ''}</td>
                        <td className="px-2 py-2 text-right">{bill ? money(bill.electricity) : ''}</td>
                        <td className="px-2 py-2 text-right">{bill?.carry_over ? money(bill.carry_over) : ''}
                          {names && earlier.get(u.id)?.map((e) => (
                            <Link key={e.id} href="/payments" className="block whitespace-nowrap text-xs font-bold text-red-700">
                              {Number(e.period.slice(5))}月未繳{e.status === 'draft' ? '' : ` ${money(e.owed)}`}
                            </Link>
                          ))}</td>
                        <td className="px-2 py-2 text-right font-bold">{bill ? money(bill.total) : ''}</td>
                        <td className="px-2 py-2">{deferred && <span className="mr-1 whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{Number(period.slice(5))}月{bill.status === 'partial' ? '未繳清' : '租金未繳'}</span>}
                          {bill && !(deferred && bill.status !== 'draft') && <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${STATUS_COLOR[bill.status]}`}>{STATUS_LABEL[bill.status]}</span>}
                          {bill && proofs.get(bill.id)?.map((p, i) => (
                            <div key={i} className="whitespace-nowrap text-xs text-slate-600">
                              {rocDate(p.date)} 匯款
                              {p.url && <a href={p.url} target="_blank" rel="noreferrer" className="ml-1 text-brand-600 underline">看截圖</a>}
                            </div>
                          ))}
                          {bill && <div className="mt-1"><DeferBadge bill={bill} /></div>}
                          {bill && bill.kind !== 'final' && <DeferForm bill={bill} back={`/bills?period=${period}`} />}</td>
                        <td className="max-w-48 px-2 py-2 text-slate-600">{bill?.note}</td>
                        <td className="px-2 py-2">{subsidy ? '有' : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-navy-100 font-bold">
                  <tr>
                    <td className="px-2 py-2" colSpan={3}>租金總額／應繳總額</td>
                    <td className="px-2 py-2 text-right">{money(rentSum)}</td>
                    <td colSpan={4} />
                    <td className="px-2 py-2 text-right">{money(totalSum)}</td>
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        );
      })}
      {earlier.size > 0 && <p className="px-1 text-sm text-slate-500">「上次未繳」欄的紅字，是之前月份到現在還沒繳的租金，分開收，沒有加進本月應繳總額。</p>}
      {bills.length === 0 && (
        <p className="rounded-xl bg-white p-4 text-slate-500">
          {rocPeriod(period)}還沒有帳單。每月 1 日會自動建立；初次上線請先執行資料匯入（見 README）。 <Link href="/" className="text-brand-600 underline">回總覽</Link>
        </p>
      )}
    </div>
  );
}
