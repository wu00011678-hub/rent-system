'use server';
import { revalidatePath } from 'next/cache';
import { unitCotenantFee } from '@/lib/cotenant';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { push } from '@/lib/line/client';
import { taipeiToday } from '@/core/dates';
import { moveInBill, moveOutText, pickReading, settleMoveOut } from '@/core/tenancy';
import { readingByPeriod } from '@/lib/meter';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const dateOf = (f: FormData, k: string) => { const v = str(f, k); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };
const intOf = (f: FormData, k: string) => { const v = str(f, k).replace(/,/g, ''); if (v === '') return null; const n = Number(v); return Number.isInteger(n) && n >= 0 ? n : NaN; };
const numOf = (f: FormData, k: string) => { const v = str(f, k).replace(/,/g, ''); if (v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : NaN; };
const fail = (unitId: string, msg: string): never => redirect(`/units/${unitId}?err=${encodeURIComponent(msg)}`);
const finish = (unitId: string, ok: string): never => {
  revalidatePath(`/units/${unitId}`); revalidatePath('/tenants'); revalidatePath('/bills'); revalidatePath('/');
  redirect(`/units/${unitId}?ok=${ok}`);
};

/**
 * 新租客入住：建立租客、合約（押金）、記錄入住電表度數，並建立入住首期帳單
 * （入住月份按日計租＋押金）。入住當天算第一天，一天租金＝月租 ÷ 當月實際天數。
 */
export async function moveIn(form: FormData) {
  const me = await requireAdmin();
  const unitId = str(form, 'unit_id'), name = str(form, 'name');
  const phone = str(form, 'phone_last4').normalize('NFKC');
  const start = dateOf(form, 'start_date'), end = dateOf(form, 'end_date');
  const rent = intOf(form, 'rent'), months = intOf(form, 'deposit_months') ?? 2, depositIn = intOf(form, 'deposit');
  const reading = numOf(form, 'reading');
  if (!name) fail(unitId, '請填租客姓名');
  if (phone && !/^\d{4}$/.test(phone)) fail(unitId, '手機後四碼必須是 4 位數字');
  if (!start || !end) fail(unitId, '請填入住日與合約到期日');
  if (end! <= start!) fail(unitId, '到期日必須晚於入住日');
  if (rent == null || Number.isNaN(rent) || rent === 0) fail(unitId, '請填月租金（整數）');
  if (Number.isNaN(months) || Number.isNaN(depositIn as number)) fail(unitId, '押金必須是整數');
  if (Number.isNaN(reading as number)) fail(unitId, '電表度數只能填數字');

  const db = await createClient();
  const { data: unit } = await db.from('units').select('id, type').eq('id', unitId).single();
  if (!unit) fail(unitId, '找不到房間');
  if (unit!.type !== 'shop' && reading == null) fail(unitId, '請填入住當天的電表度數（下個月電費從這個度數開始算）');
  const { data: active } = await db.from('tenants').select('id').eq('unit_id', unitId).eq('is_active', true);
  if (active?.length) fail(unitId, '這間房還有在租的租客，請先辦理「退租結算」再辦新租客入住');

  const bill = moveInBill({ moveInDate: start!, rent: rent!, depositMonths: months!, deposit: depositIn });
  const { data: existing } = await db.from('bills').select('id, paid_amount').eq('unit_id', unitId).eq('period', bill.period).neq('kind', 'final').maybeSingle();
  if (existing && existing.paid_amount > 0) fail(unitId, `這間房 ${bill.period} 已有帳單且已收款，請先到帳單頁處理`);

  // 舊合約結束、建立新合約
  await db.from('leases').update({ status: 'ended' }).eq('unit_id', unitId).eq('status', 'active');
  const leaseRow = { unit_id: unitId, start_date: start, end_date: end, rent, deposit: bill.deposit, note: str(form, 'note') || null, status: 'active' };
  const lease = await db.from('leases').insert(leaseRow).select('id').single();
  if (lease.error) throw new Error(lease.error.message);

  const tenantRow = { unit_id: unitId, name, phone_last4: phone || null, has_subsidy: form.get('has_subsidy') === 'on', is_primary_contact: true, is_active: true };
  const tenant = await db.from('tenants').insert(tenantRow).select('id').single();
  if (tenant.error) throw new Error(tenant.error.message);

  if (reading != null) {
    const r = await db.from('meter_readings').insert({ unit_id: unitId, period: bill.period, meter_type: 'electric', reading, confirmed: true });
    if (r.error) throw new Error(r.error.message);
  }

  const billRow = {
    unit_id: unitId, period: bill.period, kind: 'move_in', rent: bill.rent, deposit: bill.deposit,
    prorate_note: bill.days < bill.daysInMonth ? bill.note : null,
    prev_reading: null, curr_reading: null, kwh: null, electricity: 0, water_fee: 0, carry_over: 0, adjustment: 0,
    total: bill.total, paid_amount: 0, status: 'issued', due_date: start, note: '入住首期',
  };
  const b = existing
    ? await db.from('bills').update(billRow).eq('id', existing.id)
    : await db.from('bills').insert(billRow);
  if (b.error) throw new Error(b.error.message);

  await db.from('units').update({ base_rent: rent, status: 'occupied' }).eq('id', unitId);
  await audit(createAdminClient(), me.id, 'tenancy.move_in', unitId, null, { tenant: tenantRow, lease: leaseRow, reading, bill: billRow });
  finish(unitId, 'movein');
}

/**
 * 退租押金結算：退租月份按日計租、退租當天度數算電費，和之前欠款、違約扣款、其他扣款一起從押金扣除。
 * 結案：合約結束、租客停用（預設清除手機後四碼與 LINE）、房間改空房，LINE 傳結算明細給主要聯絡人。
 */
export async function settleMoveOutAction(form: FormData) {
  const me = await requireAdmin();
  const unitId = str(form, 'unit_id');
  const date = dateOf(form, 'move_out_date');
  const finalReading = numOf(form, 'final_reading');
  const penaltyMonths = intOf(form, 'penalty_months') ?? 0;
  const other = intOf(form, 'other_deduction') ?? 0, otherNote = str(form, 'other_note');
  const clearNow = form.get('clear_now') === 'on';
  const monthPaidIn = intOf(form, 'month_paid'), unpaidIn = intOf(form, 'unpaid_before');
  if (Number.isNaN(monthPaidIn as number) || Number.isNaN(unpaidIn as number)) fail(unitId, '已繳／未繳金額必須是整數');
  if (!date) fail(unitId, '請填退租日');
  if (date! > taipeiToday()) fail(unitId, '退租日不能是未來的日期，請在退租當天結算');
  if (Number.isNaN(finalReading as number)) fail(unitId, '電表度數只能填數字');
  if (Number.isNaN(other) || Number.isNaN(penaltyMonths) || penaltyMonths > 2) fail(unitId, '扣款金額必須是整數');
  if (other > 0 && !otherNote) fail(unitId, '請說明其他扣款的原因（例如清潔費、損壞賠償）');

  const db = await createClient();
  const { data: unit } = await db.from('units').select('id, type, room_no, buildings(name)').eq('id', unitId).single();
  const { data: lease } = await db.from('leases').select('id, rent, deposit, start_date, end_date').eq('unit_id', unitId).eq('status', 'active')
    .order('end_date', { ascending: false }).limit(1).maybeSingle();
  if (!unit || !lease) fail(unitId, '這間房沒有有效合約，無法結算');
  if (lease!.start_date && date! < lease!.start_date) fail(unitId, '退租日早於合約開始日');
  const isShop = unit!.type === 'shop';
  if (!isShop && finalReading == null) fail(unitId, '請填退租當天的電表度數');

  const [{ data: bills }, history, { data: rateRow }, { data: tenants }] = await Promise.all([
    db.from('bills').select('id, period, rent, total, paid_amount, status, carry_over, note').eq('unit_id', unitId).neq('kind', 'final').lte('period', date!.slice(0, 7)),
    readingByPeriod(db, unitId),
    db.from('settings').select('value').eq('key', 'electric_rate').maybeSingle(),
    db.from('tenants').select('id, name, line_user_id, line_status, is_primary_contact').eq('unit_id', unitId).eq('is_active', true),
  ]);
  const rate = Number(rateRow?.value ?? 5);
  const lastReading = pickReading(history, date!.slice(0, 7));
  const cotenantFee = await unitCotenantFee(db, unitId);
  const r = settleMoveOut({
    moveOutDate: date!, rent: lease!.rent, cotenantFee, deposit: lease!.deposit ?? 0, isShop, lastReading, finalReading, rate,
    bills: (bills ?? []) as { period: string; rent: number; total: number; paid_amount: number; status: string; carry_over: number }[],
    penaltyMonths, otherDeduction: other, otherNote, monthPaidOverride: monthPaidIn, unpaidBeforeOverride: unpaidIn,
  });
  if (!isShop && lastReading != null && finalReading! < lastReading) fail(unitId, `退租度數（${finalReading}）小於上期度數（${lastReading}），請確認`);

  const label = `${(unit!.buildings as unknown as { name: string }).name} ${unit!.room_no}`;
  const names = (tenants ?? []).map((t) => t.name).join('、');

  const mo = await db.from('move_outs').insert({
    unit_id: unitId, lease_id: lease!.id, move_out_date: date, deposit: lease!.deposit ?? 0, refund: r.refund,
    final_reading: finalReading, detail: { ...r, rent: lease!.rent, cotenantFee, rate, lastReading, penaltyMonths, otherNote }, tenant_names: names, created_by: me.id,
  }).select('id').single();
  if (mo.error) throw new Error(mo.error.message);

  // 退租當天度數：之後新租客入住前的基準
  if (finalReading != null) await db.from('meter_readings').insert({ unit_id: unitId, period: r.period, meter_type: 'electric', reading: finalReading, confirmed: true });

  // 退租月份帳單改為「退租結清」；之前未繳的帳單標為由押金扣除
  const month = (bills ?? []).find((b) => b.period === r.period);
  if (month) {
    const total = r.rentDue + r.monthOther;
    await db.from('bills').update({ kind: 'final', rent: r.rentDue, total, paid_amount: total, status: 'paid', reminders_paused: true,
      prorate_note: `${Number(r.period.slice(5))}/1–${Number(r.period.slice(5))}/${r.days} 共 ${r.days} 天`,
      note: `退租結算（${date}），由押金結清${month.note ? `；${month.note}` : ''}` }).eq('id', month.id);
  }
  // 之前未繳的帳單一律結案：有從押金扣的註明「由押金扣除」，被改成 0 的視為線下已收
  const offline = r.unpaidBefore === 0;
  for (const b of (bills ?? []).filter((x) => r.unpaidPeriods.includes(x.period))) {
    const why = offline ? '線下已收（退租結算時確認）' : '退租結算由押金扣除';
    await db.from('bills').update({ paid_amount: b.total, status: 'paid', reminders_paused: true, note: `${why}${b.note ? `；${b.note}` : ''}` }).eq('id', b.id);
  }

  // LINE 傳結算明細給主要聯絡人（清除綁定前）
  let lineSent = false;
  const primary = (tenants ?? []).find((t) => t.is_primary_contact && t.line_user_id && t.line_status !== 'blocked');
  if (primary) {
    try {
      const res = await push(primary.line_user_id!, [{ type: 'text', text: moveOutText(label, date!, r) }]);
      lineSent = res.ok;
      await createAdminClient().from('notifications_log').insert({ kind: 'move_out', target: primary.id, lease_id: lease!.id, scheduled_for: taipeiToday(),
        priority: 'P1', status: res.ok ? 'sent' : 'failed', sent_at: res.ok ? new Date().toISOString() : null, error: res.error, attempts: 1 });
    } catch (e) { console.error('move-out push', e); }
  }

  // 結案：租客停用、合約結束（提前＝terminated）、取消已簽或簽署中的續約、房間空房
  const patch: Record<string, unknown> = { is_active: false, is_primary_contact: false };
  if (clearNow) Object.assign(patch, { phone_last4: null, line_user_id: null, bound_at: null });
  await db.from('tenants').update(patch).eq('unit_id', unitId).eq('is_active', true);
  await db.from('leases').update({ status: lease!.end_date && date! < lease!.end_date ? 'terminated' : 'ended' }).eq('id', lease!.id);
  await db.from('leases').update({ status: 'terminated' }).eq('unit_id', unitId).eq('status', 'upcoming');
  await db.from('lease_renewals').update({ status: 'cancelled' }).eq('unit_id', unitId).eq('status', 'sent');
  await db.from('units').update({ status: 'vacant' }).eq('id', unitId);

  await audit(createAdminClient(), me.id, 'tenancy.move_out', unitId, { lease, tenants }, { move_out_id: mo.data.id, refund: r.refund, lines: r.lines, clearNow, lineSent });
  finish(unitId, lineSent ? 'moveout_line' : 'moveout');
}
