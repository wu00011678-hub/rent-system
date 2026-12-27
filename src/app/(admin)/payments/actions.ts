'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { taipeiToday } from '@/core/dates';
import { checkPaidOn, paidDate } from '@/core/paid-on';
import { checkDeferDate, deferralState, monthDay } from '@/core/late';

/**
 * 核對收款（規格 4.7）：輸入實收金額 → 已收款（paid）或短繳（partial）。
 * 實收與應繳的差額，下個月建立帳單時自動帶入「前期結轉」（正＝補收、負＝折抵）。
 */
export async function confirmPayment(form: FormData) {
  const me = await requireAdmin();
  const billId = String(form.get('bill_id') ?? '');
  const received = Number(String(form.get('received') ?? '').replace(/[,\s]/g, ''));
  if (!Number.isInteger(received) || received < 0) redirect(`/payments?err=${encodeURIComponent('實收金額必須是整數')}`);
  const db = await createClient();
  const { data: bill } = await db.from('bills').select('*').eq('id', billId).single();
  if (!bill) redirect('/payments?err=' + encodeURIComponent('找不到帳單'));
  const paidOn = String(form.get('paid_on') ?? '').trim();
  const badDate = paidOn && checkPaidOn(paidOn, taipeiToday());
  if (badDate) redirect('/payments?err=' + encodeURIComponent(badDate));
  // 先存匯款日期：失敗就不動帳單
  if (paidOn) {
    const { data: open } = await db.from('payments').select('*').eq('bill_id', billId).is('confirmed_at', null).order('submitted_at', { ascending: false }).limit(1);
    const proof = bill.status === 'submitted' ? open?.[0] : undefined;
    const r = proof
      ? paidDate(proof) === paidOn ? { error: null } : await db.from('payments').update({ paid_on: paidOn }).eq('id', proof.id)
      : received > 0 ? await db.from('payments').insert({ bill_id: billId, amount: received, paid_on: paidOn }) : { error: null };
    if (r.error) redirect('/payments?err=' + encodeURIComponent(r.error.message.includes('paid_on') ? '請先在 Supabase 執行 13_bill_deferral.sql' : r.error.message));
  }
  const paid = bill.paid_amount + received;
  const status = paid >= bill.total ? 'paid' : 'partial';
  const { error } = await db.from('bills').update({ paid_amount: paid, status }).eq('id', billId);
  if (error) throw new Error(error.message);
  await db.from('payments').update({ confirmed_by: me.id, confirmed_at: new Date().toISOString() }).eq('bill_id', billId).is('confirmed_at', null);
  await audit(createAdminClient(), me.id, 'bill.payment_confirmed', billId, { paid_amount: bill.paid_amount, status: bill.status }, { paid_amount: paid, status, received, paid_on: paidOn || null });
  revalidatePath('/payments'); revalidatePath('/bills'); revalidatePath('/');
  const diff = bill.total - paid;
  // 延後繳的短繳、或下個月帳單早已建立時，差額不會自動帶入
  const [, m] = bill.period.split('-');
  const past = bill.period < taipeiToday().slice(0, 7);
  const note = diff === 0 ? '已收款'
    : diff > 0 && (past || bill.deferred_until) ? `已登記，還差 ${diff.toLocaleString('zh-TW')} 元，留在 ${Number(m)} 月這張帳單`
    : diff < 0 && past ? `已收款，多匯 ${(-diff).toLocaleString('zh-TW')} 元（本月帳單已建立，不會自動折抵）` : diff > 0 ? `已登記，短繳 ${diff.toLocaleString('zh-TW')} 元，會帶入下月補收` : `已收款，多匯 ${(-diff).toLocaleString('zh-TW')} 元，會帶入下月折抵`;
  redirect(`/payments?ok=${encodeURIComponent(note)}`);
}

/** 退回「已回報待核對」：證明有誤時改回未繳，15／22 日會再催繳。 */
export async function rejectPayment(form: FormData) {
  const me = await requireAdmin();
  const billId = String(form.get('bill_id') ?? '');
  const db = await createClient();
  const { data: bill } = await db.from('bills').select('paid_amount').eq('id', billId).single();
  const status = (bill?.paid_amount ?? 0) > 0 ? 'partial' : 'issued';
  await db.from('bills').update({ status }).eq('id', billId).eq('status', 'submitted');
  await audit(createAdminClient(), me.id, 'bill.payment_rejected', billId, { status: 'submitted' }, { status });
  revalidatePath('/payments');
  redirect('/payments?ok=' + encodeURIComponent('已退回，帳單改為未繳'));
}

/**
 * 整月一鍵標為已收款（例如匯入的歷史月份）：該月所有 未繳／短繳／待核對 帳單改為全額已收。
 * 待度數（draft）的帳單金額未定、延後繳的還沒收到，都不會被標記。需勾選確認，並寫入審計紀錄。
 */
export async function markPeriodPaid(form: FormData) {
  const me = await requireAdmin();
  const period = String(form.get('period') ?? '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || form.get('confirm') !== 'yes') redirect('/payments?err=' + encodeURIComponent('請勾選確認'));
  const db = await createClient();
  const { data: open } = await db.from('bills').select('*').eq('period', period).in('status', ['issued', 'partial', 'submitted']);
  const today = taipeiToday();
  const bills = (open ?? []).filter((b) => !deferralState(b, today));
  const now = new Date().toISOString();
  for (const b of bills) {
    const { error } = await db.from('bills').update({ paid_amount: b.total, status: 'paid' }).eq('id', b.id);
    if (error) throw new Error(error.message);
  }
  if (bills.length) await db.from('payments').update({ confirmed_by: me.id, confirmed_at: now }).in('bill_id', bills.map((b) => b.id)).is('confirmed_at', null);
  await audit(createAdminClient(), me.id, 'bill.period_marked_paid', period, bills.map(({ id, total, paid_amount, status }) => ({ id, total, paid_amount, status })), { count: bills.length });
  revalidatePath('/payments'); revalidatePath('/bills'); revalidatePath('/');
  const [y, m] = period.split('-');
  redirect('/payments?ok=' + encodeURIComponent(`${Number(y) - 1911}年${Number(m)}月共 ${bills.length} 筆已標為已收款`));
}

/**
 * 延後繳：在帳單標註約定繳納日（空白＝取消）。內部標註，租客看不到。
 * 約定日前不催繳；約定日還沒繳才提醒租客，並列入管理摘要。
 */
export async function setDeferral(form: FormData) {
  const me = await requireAdmin();
  const billId = String(form.get('bill_id') ?? ''), date = String(form.get('date') ?? '').trim();
  const raw = String(form.get('back') ?? '');
  const back = /^\/bills\?period=\d{4}-\d{2}$/.test(raw) ? raw : '/payments';
  const go = (k: 'ok' | 'err', msg: string): never => redirect(`${back}${back.includes('?') ? '&' : '?'}${k}=${encodeURIComponent(msg)}`);
  const today = taipeiToday();
  const bad = date && checkDeferDate(date, today);
  if (bad) go('err', bad);
  const db = await createClient();
  const { data: bill } = await db.from('bills').select('*').eq('id', billId).maybeSingle();
  if (!bill) return go('err', '找不到帳單');
  if (date && !['draft', 'issued', 'partial'].includes(bill.status)) go('err', '這張帳單已繳或已回報匯款，不用設延後繳');
  if (date && bill.status === 'partial') {
    // 短繳差額已帶入之後的帳單時再延後，會變成同一筆錢收兩次
    const { data: later } = await db.from('bills').select('id').eq('unit_id', bill.unit_id).gt('period', bill.period).gt('carry_over', 0).limit(1);
    if (later?.length) go('err', '這筆短繳的差額已經併入下個月帳單，請改在下個月那張設延後繳');
  }
  const next = { deferred_until: date || null };
  const { error } = await db.from('bills').update(next).eq('id', billId);
  if (error) go('err', error.message.includes('deferred_until') ? '請先在 Supabase 執行 13_bill_deferral.sql' : error.message);
  await audit(createAdminClient(), me.id, 'bill.deferral', billId, { deferred_until: bill.deferred_until ?? null }, next);
  revalidatePath('/payments'); revalidatePath('/bills'); revalidatePath('/');
  go('ok', date ? `已標為延後繳，約定 ${monthDay(date)}。這天之前不會催繳，仍會提醒上傳電表` : '已取消延後繳，恢復正常提醒');
}
