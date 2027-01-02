import { SubmitButton } from '@/app/SubmitButton';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { LeaseRow, TenantRow } from '@/lib/data';
import { money, rocDate } from '@/lib/format';
import { setPhoneLast4, setPrimaryContact, unbindLine } from '../../actions';
import { addLease, addTenant, clearFormerTenant, moveOutTenant, updateCotenantFee, updateLease, updateTenant } from '../actions';
import { LockForm } from '../../LockForm';
import { RenewalSection } from './RenewalSection';
import { MoveInForm } from './MoveInForm';
import { MoveOutForm } from './MoveOutForm';
import { readingByPeriod } from '@/lib/meter';
import { taipeiToday } from '@/core/dates';
import { cotenantFeeDue, defaultCotenantFee } from '@/core/cotenant';
import type { MoveOutResult } from '@/core/tenancy';

const input = 'rounded-lg border border-slate-300 p-3';
const btn = 'rounded-xl bg-navy-700 px-4 py-3 font-medium text-white';
const card = 'rounded-2xl bg-white p-4 shadow-sm';

/** 房間管理：租客資料、退租、新入住、合約（含歷史）。 */
export default async function UnitPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string; sent?: string }> }) {
  const { id } = await params;
  const { ok, err, sent } = await searchParams;
  const db = await createClient();
  const { data: unit } = await db.from('units')
    .select('*, buildings(name), tenants(*), leases(id, unit_id, start_date, end_date, rent, deposit, note, status, renewal_status)')
    .eq('id', id).maybeSingle();
  if (!unit) notFound();
  const tenants = (unit.tenants as TenantRow[]).sort((a, b) => Number(b.is_active) - Number(a.is_active) || Number(b.is_primary_contact) - Number(a.is_primary_contact));
  const active = tenants.filter((t) => t.is_active), former = tenants.filter((t) => !t.is_active);
  const leases = (unit.leases as (LeaseRow & { rent: number; deposit: number | null; note: string | null })[])
    .sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''));
  const current = leases.find((l) => l.status === 'active');
  const upcoming = leases.find((l) => l.status === 'upcoming');
  const title = `${(unit.buildings as { name: string }).name} ${unit.room_no}`;
  const today = taipeiToday();
  const fee = cotenantFeeDue(unit.cotenant_fee, active.length);
  const [{ data: sBills }, readings, { data: rateRow }, { data: moveOuts }] = await Promise.all([
    db.from('bills').select('period, rent, total, paid_amount, status, carry_over').eq('unit_id', id).neq('kind', 'final').lte('period', today.slice(0, 7)),
    current && active.length ? readingByPeriod(db, id) : Promise.resolve([]),
    db.from('settings').select('value').eq('key', 'electric_rate').maybeSingle(),
    db.from('move_outs').select('id, move_out_date, deposit, refund, tenant_names, detail').eq('unit_id', id).order('move_out_date', { ascending: false }),
  ]);

  // 加價從幾月開始收：本月帳單還沒繳才可以選本月
  const thisBill = (sBills ?? []).find((b) => b.period === today.slice(0, 7));
  const month = Number(today.slice(5, 7)), next = (month % 12) + 1;
  const feeFields = (value: number) => (
    <>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">每月加價金額（元）</span>
        <input name="cotenant_fee" inputMode="numeric" pattern="[0-9,]*" defaultValue={value} required className={`${input} w-36`} /></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">從幾月開始收</span>
        <select name="fee_from" defaultValue="next" className={input}>
          <option value="next">{thisBill ? `${next} 月帳單起` : '下一張帳單起'}</option>
          {thisBill && ['draft', 'issued'].includes(thisBill.status) && <option value="this">{month} 月帳單起（本月還沒繳）</option>}
        </select></label>
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <Link href="/tenants" className="text-navy-700">‹ 租客列表</Link>
        <span className={`rounded-full px-3 py-1 text-sm ${unit.status === 'vacant' ? 'bg-slate-200' : 'bg-emerald-100 text-emerald-800'}`}>{unit.status === 'vacant' ? '空房' : '在租'}</span>
      </div>
      <h1 className="text-2xl font-bold text-navy-800">{title}</h1>
      {err && <p className="rounded-lg bg-red-50 p-3 text-red-700">{err}</p>}
      {active.length > 2 && <p className="rounded-lg bg-orange-50 p-3 text-orange-800">這間房目前有 {active.length} 位在租租客，超過上限 2 位。若是測試時多加的，請對多餘的人按「辦理退租」。</p>}
      {ok && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{
        ok === 'renewal' ? `續約書已送出，LINE 已通知 ${sent ?? 0} 位租客。` : ok === 'remind' ? `已再次通知 ${sent ?? 0} 位租客。`
        : ok === 'movein' ? '已辦好入住：合約、入住度數與首期帳單都建立了。租客綁定 LINE 後傳「帳單」就看得到首期金額。'
        : ok === 'moveout_line' ? '退租結算完成，明細已用 LINE 傳給租客。' : ok === 'moveout' ? '退租結算完成（租客沒有綁定 LINE，明細沒有傳送）。' : '已儲存。'}</p>}

      {/* 目前租客 */}
      <section className={card}>
        <h2 className="mb-3 text-lg font-bold text-navy-800">目前租客</h2>
        {active.length === 0 && <p className="text-slate-500">目前沒有租客。新租客入住請在下方新增。</p>}
        <div className="flex flex-col gap-4">
          {active.map((t) => (
            <div key={t.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3">
              <div className="text-sm text-slate-500">
                {t.is_primary_contact ? '主要聯絡人' : '共同承租人'}・{t.line_user_id ? (t.line_status === 'blocked' ? 'LINE 已封鎖' : 'LINE 已綁定') : '未綁定 LINE'}
              </div>
              <LockForm action={updateTenant} saved saveLabel="儲存" buttonClassName={btn} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="tenant_id" value={t.id} /><input type="hidden" name="unit_id" value={id} />
                <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">姓名</span>
                  <input name="name" defaultValue={t.name} required className={input} /></label>
                <label className="flex items-center gap-2 py-3"><input type="checkbox" name="has_subsidy" defaultChecked={t.has_subsidy} className="size-5" />租屋補助</label>
                <label className="flex items-center gap-2 py-3"><input type="checkbox" name="is_manager_resident" defaultChecked={t.is_manager_resident} className="size-5" />管理員住戶</label>
              </LockForm>
              {!t.is_primary_contact && (
                <LockForm action={updateCotenantFee} saved={unit.cotenant_fee != null} saveLabel="儲存" buttonClassName={btn} className="flex flex-wrap items-end gap-3 rounded-lg bg-orange-50 p-3"
                  after={current && <p className="w-full text-sm text-slate-600">每月租金：合約 {money(current.rent)}＋加價 {money(fee)}＝<b>{money(current.rent + fee)} 元</b></p>}>
                  <input type="hidden" name="unit_id" value={id} />
                  {feeFields(unit.cotenant_fee ?? 0)}
                </LockForm>
              )}
              <LockForm action={setPhoneLast4} saved={!!t.phone_last4} saveLabel="儲存" buttonClassName={btn} className="flex items-end gap-3">
                <input type="hidden" name="tenant_id" value={t.id} />
                <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">手機後四碼</span>
                  <input name="phone_last4" defaultValue={t.phone_last4 ?? ''} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} className={`${input} w-28 text-center tracking-widest`} /></label>
              </LockForm>
              <div className="flex flex-wrap gap-2">
                {!t.is_primary_contact && (
                  <form action={setPrimaryContact}><input type="hidden" name="tenant_id" value={t.id} /><input type="hidden" name="unit_id" value={id} />
                    <SubmitButton className="rounded-lg border border-slate-300 px-3 py-2 text-sm">設為主要聯絡人</SubmitButton></form>
                )}
                {t.line_user_id && (
                  <form action={unbindLine}><input type="hidden" name="tenant_id" value={t.id} />
                    <SubmitButton className="rounded-lg border border-slate-300 px-3 py-2 text-sm">解除 LINE 綁定</SubmitButton></form>
                )}
              </div>
              <details className="rounded-lg bg-red-50 p-3">
                <summary className="cursor-pointer font-medium text-red-700">只讓這位租客退出（不結算押金）</summary>
                <form action={moveOutTenant} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="tenant_id" value={t.id} /><input type="hidden" name="unit_id" value={id} />
                  <label className="flex items-center gap-2"><input type="checkbox" name="clear_now" defaultChecked className="size-5" />立即清除手機後四碼並解除 LINE 綁定（取消勾選＝稍後處理，會列入總覽待辦）</label>
                  {active.length === 1 && <p className="text-sm text-red-700">這是房間最後一位租客：目前合約會標為結束，房間改為空房。</p>}
                  <label className="flex items-center gap-2"><input type="checkbox" required className="size-5" />我確認 {t.name} 要退租</label>
                  <SubmitButton className="rounded-xl bg-red-600 px-4 py-3 font-bold text-white">確認退租</SubmitButton>
                </form>
              </details>
            </div>
          ))}
        </div>
      </section>

      {/* 新租客入住（空房）：按日計租＋押金首期帳單 */}
      {active.length === 0 && (
        <section className={card}>
          <h2 className="mb-1 text-lg font-bold text-navy-800">新租客入住</h2>
          <p className="mb-3 text-sm text-slate-500">填好後下方會先算出首期金額（入住月份按日計租＋押金），確認後一次建立租客、合約和首期帳單。</p>
          <MoveInForm unitId={id} isShop={unit.type === 'shop'} baseRent={unit.base_rent} />
        </section>
      )}

      {/* 退租押金結算：整間房退租 */}
      {current && active.length > 0 && (
        <section className={card}>
          <details>
            <summary className="cursor-pointer text-lg font-bold text-red-700">退租結算（押金）</summary>
            <p className="my-3 text-sm text-slate-500">退租月份按住的天數計租，退租當天的度數算電費，和其他扣款一起從押金扣除，算出當場應退的押金。</p>
            <MoveOutForm unitId={id} isShop={unit.type === 'shop'} today={today} rent={current.rent} cotenantFee={fee} deposit={current.deposit ?? 0}
              rate={Number(rateRow?.value ?? 5)} bills={sBills ?? []} readings={readings}
              tenantNames={active.map((t) => t.name).join('、')} hasLine={active.some((t) => t.is_primary_contact && !!t.line_user_id)} />
          </details>
        </section>
      )}

      {/* 加入共同承租人：已有 1 位（需勾選確認）；滿 2 位＝不顯示 */}
      {active.length === 0 ? null : active.length < 2 ? (
        <section className={card}>
          <h2 className="mb-1 text-lg font-bold text-navy-800">加入共同承租人</h2>
          <p className="mb-3 text-sm text-slate-500">這間房已有 {active[0]!.name}。要換租客，請先辦理「退租結算」，不要在這裡新增。</p>
          <form action={addTenant} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="unit_id" value={id} />
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">姓名</span><input name="name" required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">手機後四碼</span>
              <input name="phone_last4" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} className={`${input} w-28 text-center tracking-widest`} /></label>
            {feeFields(defaultCotenantFee((unit.buildings as { name: string }).name, unit.type === 'shop'))}
            <label className="flex items-center gap-2 py-3"><input type="checkbox" name="has_subsidy" className="size-5" />租屋補助</label>
            {active.length > 0 && <label className="flex items-center gap-2 py-3"><input type="checkbox" name="confirm_cotenant" required className="size-5" />確認是和 {active[0]!.name} 同住的共同承租人</label>}
            <SubmitButton className="rounded-xl bg-brand-500 px-5 py-3 font-bold text-white">新增</SubmitButton>
          </form>
        </section>
      ) : (
        <p className="rounded-xl bg-white p-4 text-sm text-slate-500 shadow-sm">這間房已有 2 位租客（上限）。要換人請先辦理退租。</p>
      )}

      {/* 合約 */}
      <section className={card}>
        <h2 className="mb-3 text-lg font-bold text-navy-800">合約</h2>
        {current ? (
          <LockForm key={current.id} action={updateLease} saved saveLabel="儲存更正" buttonClassName={btn} buttonBoxClassName="md:col-span-3" className="mb-4 grid gap-3 md:grid-cols-3">
            <input type="hidden" name="lease_id" value={current.id} /><input type="hidden" name="unit_id" value={id} />
            <p className="text-sm text-slate-500 md:col-span-3">目前合約（打錯可在這裡更正）{fee > 0 && `。月租金請填不含共同承租人加價的金額，加價 ${money(fee)} 元會自動加上`}</p>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">開始日</span><input type="date" name="start_date" defaultValue={current.start_date ?? ''} required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">到期日</span><input type="date" name="end_date" defaultValue={current.end_date ?? ''} required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">月租金</span><input name="rent" inputMode="numeric" defaultValue={current.rent} required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">押金</span><input name="deposit" inputMode="numeric" defaultValue={current.deposit ?? ''} className={input} /></label>
            <label className="flex flex-col gap-1 md:col-span-2"><span className="text-sm text-slate-500">備註</span><input name="note" defaultValue={current.note ?? ''} className={input} /></label>
          </LockForm>
        ) : <p className="mb-4 text-slate-500">目前沒有有效合約。</p>}
        {upcoming && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-emerald-800">已簽好續約：{rocDate(upcoming.start_date)}～{rocDate(upcoming.end_date)}・月租 {money(upcoming.rent)} 元，開始日當天自動生效。</p>}
        <details className="rounded-lg bg-navy-50 p-3">
          <summary className="cursor-pointer font-medium text-navy-700">手動建立新合約（新租客入住請用上方「新租客入住」）</summary>
          <form action={addLease} className="mt-3 grid gap-3 md:grid-cols-3">
            <input type="hidden" name="unit_id" value={id} />
            {current && <p className="text-sm text-orange-700 md:col-span-3">目前合約會標為「已結束」並保留在歷史紀錄。</p>}
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">開始日</span><input type="date" name="start_date" required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">到期日</span><input type="date" name="end_date" required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">月租金</span><input name="rent" inputMode="numeric" defaultValue={unit.base_rent || ''} required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">押金</span><input name="deposit" inputMode="numeric" className={input} /></label>
            <label className="flex flex-col gap-1 md:col-span-2"><span className="text-sm text-slate-500">備註</span><input name="note" className={input} /></label>
            <div className="md:col-span-3"><SubmitButton className="rounded-xl bg-brand-500 px-5 py-3 font-bold text-white">建立合約</SubmitButton></div>
          </form>
        </details>
        {leases.filter((l) => l.status === 'ended' || l.status === 'terminated').length > 0 && (
          <div className="mt-4">
            <h3 className="mb-2 text-sm font-medium text-slate-500">合約歷史</h3>
            <ul className="flex flex-col gap-1 text-sm">
              {leases.filter((l) => l.status === 'ended' || l.status === 'terminated').map((l) => (
                <li key={l.id} className="text-slate-600">{rocDate(l.start_date)}～{rocDate(l.end_date)}・{money(l.rent)} 元・{l.status === 'ended' ? '已結束' : '提前終止'}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <RenewalSection unitId={id} hasLease={!!current} hasUpcoming={!!upcoming} currentEnd={current?.end_date ?? null}
        currentRent={current?.rent ?? unit.base_rent} currentDeposit={current?.deposit ?? null} cotenantFee={fee} tenants={active} />

      {/* 退租結算紀錄 */}
      {(moveOuts ?? []).length > 0 && (
        <section className={card}>
          <h2 className="mb-3 text-lg font-bold text-navy-800">退租結算紀錄</h2>
          <div className="flex flex-col gap-2">
            {(moveOuts ?? []).map((m) => { const d = m.detail as MoveOutResult; return (
              <details key={m.id} className="rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer">{rocDate(m.move_out_date)}・{m.tenant_names}・{m.refund >= 0 ? `退還押金 ${money(m.refund)} 元` : `租客補繳 ${money(-m.refund)} 元`}</summary>
                <table className="mt-2 w-full text-sm"><tbody>
                  {d.lines.map((l, i) => <tr key={i}><td className="py-1 pr-2">{l.label}</td><td className="whitespace-nowrap text-right">{i === 0 ? money(l.amount) : `${l.amount < 0 ? '−' : '＋'}${money(Math.abs(l.amount))}`}</td></tr>)}
                </tbody></table>
              </details>); })}
          </div>
        </section>
      )}

      {/* 已退租 */}
      {former.length > 0 && (
        <section className={card}>
          <h2 className="mb-3 text-lg font-bold text-navy-800">已退租</h2>
          <ul className="flex flex-col gap-2">
            {former.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-600">{t.name}{(t.phone_last4 || t.line_user_id) && <span className="ml-2 text-sm text-red-700">尚未清除手機後四碼／LINE 綁定</span>}</span>
                {(t.phone_last4 || t.line_user_id) && (
                  <form action={clearFormerTenant}><input type="hidden" name="tenant_id" value={t.id} /><input type="hidden" name="unit_id" value={id} />
                    <SubmitButton className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700">立即清除</SubmitButton></form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
