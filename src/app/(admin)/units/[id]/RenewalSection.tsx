import { SubmitButton } from '@/app/SubmitButton';
import { SignaturePad } from '@/app/SignaturePad';
import { taipeiToday } from '@/core/dates';
import { defaultRenewalPeriod } from '@/core/renewal';
import { HANDOVER_ITEMS } from '@/core/lease-template';
import type { TenantRow } from '@/lib/data';
import { money, rocDate } from '@/lib/format';
import { contractUrl, taipeiStamp, type RenewalRow, type SignerRow } from '@/lib/renewal';
import { createClient } from '@/lib/supabase/server';
import { cancelRenewal, createRenewal, remindRenewal, retryFinalize } from '../renewal-actions';

const input = 'rounded-lg border border-slate-300 p-3';
const card = 'rounded-2xl bg-white p-4 shadow-sm';
const small = 'rounded-lg border border-slate-300 px-3 py-2 text-sm';

interface Props {
  unitId: string; hasLease: boolean; hasUpcoming: boolean; currentEnd: string | null;
  currentRent: number; currentDeposit: number | null; tenants: TenantRow[];
}

/** 房間頁「線上續約」：建立並簽名送出、追蹤誰簽了、下載已簽 PDF。 */
export async function RenewalSection(p: Props) {
  const db = await createClient();
  const { data: rows, error } = await db.from('lease_renewals')
    .select('*, lease_renewal_signers(*)').eq('unit_id', p.unitId).order('sent_at', { ascending: false }).limit(10);
  if (error) {
    return (
      <section id="renewal" className={card}>
        <h2 className="mb-2 text-lg font-bold text-navy-800">線上續約</h2>
        <p className="rounded-lg bg-orange-50 p-3 text-orange-800">線上續約功能尚未啟用：請先在 Supabase SQL Editor 執行 06_lease_renewals.sql。</p>
      </section>
    );
  }
  const renewals = (rows ?? []) as (RenewalRow & { lease_renewal_signers: SignerRow[] })[];
  const open = renewals.find((r) => r.status === 'sent');
  const done = renewals.filter((r) => r.status === 'signed');
  const { data: last } = await db.from('lease_renewals').select('landlord_name, landlord_info').order('sent_at', { ascending: false }).limit(1).maybeSingle();
  const lastHere = renewals[0] as (RenewalRow & { handover?: string[] | null }) | undefined; // 這間房上次勾的點交物品
  const { data: unitRow } = await db.from('units').select('buildings(name, address)').eq('id', p.unitId).single();
  const bld = unitRow?.buildings as unknown as { name: string; address: string | null } | undefined;
  const today = taipeiToday();
  const def = defaultRenewalPeriod(p.currentEnd, today);
  const unbound = p.tenants.filter((t) => !t.line_user_id);
  const noPhone = p.tenants.filter((t) => !t.phone_last4);

  return (
    <section id="renewal" className={card}>
      <h2 className="mb-1 text-lg font-bold text-navy-800">線上續約</h2>
      <p className="mb-3 text-sm text-slate-500">契約條文照北成路紙本合約與特約條款。您先簽名送出，租客在 LINE 收到續約書，看完後填資料並簽名。雙方都簽完，系統自動產生 PDF 傳給雙方，並建立新合約。</p>

      {open && (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-orange-200 bg-orange-50 p-3">
          <div className="font-medium text-orange-900">等待租客簽名・{rocDate(open.start_date)}～{rocDate(open.end_date)}・月租 {money(open.rent)} 元</div>
          <div className="text-sm text-orange-900">送出：{taipeiStamp(open.sent_at)}{open.review_until > today && `｜審閱期滿：${rocDate(open.review_until)}（當天起可簽）`}</div>
          <ul className="flex flex-col gap-1 text-sm">
            {open.lease_renewal_signers.map((s) => {
              const t = p.tenants.find((x) => x.id === s.tenant_id);
              return (
                <li key={s.id}>
                  {s.signed_at ? '✅' : '⏳'} {s.name}：{s.signed_at ? `已簽 ${taipeiStamp(s.signed_at)}` : !t ? '已不是在租租客（請取消重建）' : !t.line_user_id ? '未綁定 LINE，無法簽名' : '尚未簽名'}
                  {s.failed_attempts >= 5 && <span className="ml-1 text-red-700">（手機後四碼錯誤太多次，已鎖定，請取消重建）</span>}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            <form action={remindRenewal}><input type="hidden" name="renewal_id" value={open.id} /><input type="hidden" name="unit_id" value={p.unitId} />
              <SubmitButton className={small}>再傳一次 LINE 通知</SubmitButton></form>
            {open.lease_renewal_signers.every((s) => s.signed_at) && (
              <form action={retryFinalize}><input type="hidden" name="renewal_id" value={open.id} /><input type="hidden" name="unit_id" value={p.unitId} />
                <SubmitButton className={small}>重新產生 PDF</SubmitButton></form>
            )}
            <form action={cancelRenewal}><input type="hidden" name="renewal_id" value={open.id} /><input type="hidden" name="unit_id" value={p.unitId} />
              <SubmitButton className={`${small} border-red-300 text-red-700`}>取消這份續約書</SubmitButton></form>
          </div>
          <details className="text-sm"><summary className="cursor-pointer text-slate-600">查看續約書全文</summary>
            <pre className="mt-2 whitespace-pre-wrap font-sans text-slate-700">{open.body}</pre></details>
        </div>
      )}

      {!open && p.hasLease && !p.hasUpcoming && (
        <details className="rounded-lg bg-navy-50 p-3">
          <summary className="cursor-pointer font-medium text-navy-700">建立線上續約書（傳到租客 LINE 簽名）</summary>
          {(unbound.length > 0 || noPhone.length > 0) && (
            <p className="mt-3 rounded-lg bg-orange-50 p-3 text-sm text-orange-800">
              {unbound.length > 0 && `${unbound.map((t) => t.name).join('、')} 還沒綁定 LINE，無法線上簽名。`}
              {noPhone.length > 0 && `${noPhone.map((t) => t.name).join('、')} 沒有手機後四碼，簽名時無法驗證身分，請先在上方填寫。`}
            </p>
          )}
          <form action={createRenewal} className="mt-3 grid gap-3 md:grid-cols-3">
            <input type="hidden" name="unit_id" value={p.unitId} />
            {p.currentEnd ? (
              <div className="flex flex-col gap-1"><span className="text-sm text-slate-500">續約開始日（自動接上一份合約）</span>
                <input type="hidden" name="start_date" value={def.start} />
                <span className="rounded-lg bg-slate-100 p-3">{rocDate(def.start)}</span>
                <span className="text-xs text-slate-500">目前合約 {rocDate(p.currentEnd)} 到期，隔天開始，中間不會斷。要改請先更正上方「目前合約」的到期日。</span></div>
            ) : (
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">續約開始日</span><input type="date" name="start_date" defaultValue={def.start} required className={input} /></label>
            )}
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">續約到期日</span><input type="date" name="end_date" defaultValue={def.end} required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">月租金</span><input name="rent" inputMode="numeric" defaultValue={p.currentRent || ''} required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">押金</span><input name="deposit" inputMode="numeric" defaultValue={p.currentDeposit ?? ''} className={input} /></label>
            <label className="flex flex-col gap-1 md:col-span-2"><span className="text-sm text-slate-500">出租人（甲方）姓名</span><input name="landlord_name" defaultValue={last?.landlord_name ?? ''} required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">甲方身分證號碼</span><input name="landlord_id" defaultValue={last?.landlord_info?.id_number ?? ''} required className={input} /></label>
            <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">甲方電話</span><input name="landlord_phone" inputMode="tel" defaultValue={last?.landlord_info?.phone ?? ''} required className={input} /></label>
            <label className="flex flex-col gap-1 md:col-span-2"><span className="text-sm text-slate-500">甲方住址</span><input name="landlord_address" defaultValue={last?.landlord_info?.address ?? ''} required className={input} /></label>
            <p className="text-sm text-slate-600 md:col-span-3">契約地址：{bld?.address
              ? bld.address
              : <span className="text-red-700">尚未填寫，請先到「棟別」頁填 {bld?.name} 的契約地址</span>}</p>
            <fieldset className="md:col-span-3"><legend className="text-sm text-slate-500">點交附件：這間房有的物品（會打 ■）</legend>
              <div className="mt-1 grid grid-cols-2 gap-2 md:grid-cols-4">
                {HANDOVER_ITEMS.map((i) => (
                  <label key={i.name} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="handover" value={i.name} defaultChecked={lastHere?.handover?.includes(i.name) ?? false} className="size-5" />{i.name}</label>
                ))}
              </div></fieldset>
            <p className="text-sm text-slate-600 md:col-span-3">承租人：{p.tenants.map((t, i) => `${t.name}（${i === 0 ? '乙方' : '丙方'}）`).join('、')}，每位都要簽名。契約條文照您的紙本合約，只帶入上面的資料。</p>
            <div className="md:col-span-3"><span className="text-sm text-slate-500">甲方簽名</span><SignaturePad name="landlord_sig" /></div>
            <label className="flex items-center gap-2 md:col-span-3"><input type="checkbox" required className="size-5" />我已確認以上內容，簽名並傳給租客</label>
            <div className="md:col-span-3"><SubmitButton className="rounded-xl bg-brand-500 px-5 py-3 font-bold text-white">簽名並送出續約書</SubmitButton></div>
          </form>
        </details>
      )}
      {!open && !p.hasLease && <p className="text-sm text-slate-500">這間房沒有有效合約。新租客請當面簽紙本合約，再到上方「建立新合約」登記。</p>}

      {done.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-sm font-medium text-slate-500">已完成的線上續約</h3>
          <ul className="flex flex-col gap-2 text-sm">
            {done.map((r) => (
              <li key={r.id} className="rounded-lg border border-slate-200 p-2">
                <div>{rocDate(r.start_date)}～{rocDate(r.end_date)}・{money(r.rent)} 元・完成 {r.completed_at ? taipeiStamp(r.completed_at) : ''}</div>
                <a href={contractUrl(r.access_token)} target="_blank" rel="noreferrer" className="font-medium text-navy-700 underline">下載已簽署 PDF</a>
                <div className="break-all text-xs text-slate-400">PDF 指紋 {r.pdf_sha256}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
