'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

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
  const { data: bill } = await db.from('bills').select('id, total, paid_amount, status').eq('id', billId).single();
  if (!bill) redirect('/payments?err=' + encodeURIComponent('找不到帳單'));
  const paid = bill.paid_amount + received;
  const status = paid >= bill.total ? 'paid' : 'partial';
  const { error } = await db.from('bills').update({ paid_amount: paid, status }).eq('id', billId);
  if (error) throw new Error(error.message);
  await db.from('payments').update({ confirmed_by: me.id, confirmed_at: new Date().toISOString() }).eq('bill_id', billId).is('confirmed_at', null);
  await audit(createAdminClient(), me.id, 'bill.payment_confirmed', billId, { paid_amount: bill.paid_amount, status: bill.status }, { paid_amount: paid, status, received });
  revalidatePath('/payments'); revalidatePath('/bills'); revalidatePath('/');
  const diff = bill.total - paid;
  const note = diff === 0 ? '已收款' : diff > 0 ? `已登記，短繳 ${diff.toLocaleString('zh-TW')} 元，會帶入下月補收` : `已收款，多匯 ${(-diff).toLocaleString('zh-TW')} 元，會帶入下月折抵`;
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
