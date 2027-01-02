import { after } from 'next/server';
import { checkPaidOn, PAID_ON_MAX_DAYS } from '@/core/paid-on';
import { addDays } from '@/core/late';
import { notifyPaymentProof } from '@/lib/digest';
import { tenantFromRequest } from '@/lib/tenant-context';

export const maxDuration = 30;
const err = (message: string, status = 400) => Response.json({ error: message }, { status });

/** 匯款證明頁資料：本月帳單（含金額與狀態）與該棟收款帳戶。 */
export async function GET(req: Request) {
  const ctx = await tenantFromRequest(req);
  if (ctx instanceof Response) return ctx;
  const { db, unit, period, today } = ctx;
  // 前幾個月還沒繳的先繳（拖到下個月才匯款時，截圖要歸到原本那個月）；都繳清了才是本月帳單；本月尚未出帳時取最近一張未繳清的
  const { data: bills } = await db.from('bills').select('id, period, total, paid_amount, status, reminders_paused').eq('unit_id', unit.id)
    .neq('kind', 'final').lte('period', period).order('period', { ascending: false }).limit(6);
  const xs = bills ?? [];
  const overdue = xs.filter((b) => b.period < period && !b.reminders_paused && (b.status === 'issued' || b.status === 'partial')).at(-1);
  const pick = overdue ?? xs.find((b) => b.period === period) ?? xs.find((b) => b.status !== 'paid') ?? null;
  const bill = pick && { id: pick.id, period: pick.period, total: pick.total, paid_amount: pick.paid_amount, status: pick.status };
  return Response.json({ building: unit.building.name, roomNo: unit.room_no, name: ctx.tenant.name, bank: unit.building, bill, today, minDate: addDays(today, -PAID_ON_MAX_DAYS) });
}

/**
 * 上傳匯款證明（規格 4.2）：截圖或貼上網銀文字擇一；金額預設應繳總額可改；後五碼選填。
 * 上傳後帳單狀態改為「已回報待核對」（submitted），15／22 日不再催繳。
 */
export async function POST(req: Request) {
  const ctx = await tenantFromRequest(req);
  if (ctx instanceof Response) return ctx;
  const { db, unit, tenant, today } = ctx;
  const form = await req.formData();
  const billId = String(form.get('bill_id') ?? '');
  const amount = Number(String(form.get('amount') ?? '').replace(/[,\s]/g, ''));
  const last5 = String(form.get('last5') ?? '').replace(/\D/g, '');
  const text = String(form.get('proof_text') ?? '').trim().slice(0, 2000);
  const paidOn = String(form.get('paid_on') ?? '').trim() || today;
  const photo = form.get('photo');
  if (!Number.isInteger(amount) || amount <= 0) return err('請輸入正確的匯款金額');
  const badDate = checkPaidOn(paidOn, today);
  if (badDate) return err(badDate);
  if (last5 && last5.length !== 5) return err('匯款帳號後五碼應為 5 位數字');
  const hasPhoto = photo instanceof File && photo.size > 0;
  if (!hasPhoto && !text) return err('請上傳轉帳截圖，或貼上網銀轉帳文字');
  if (hasPhoto && (photo.size > 5 * 1024 * 1024 || !photo.type.startsWith('image/'))) return err('截圖須為 5MB 以內的圖片');

  const { data: bill } = await db.from('bills').select('id, status, period, total, paid_amount').eq('id', billId).eq('unit_id', unit.id).maybeSingle();
  if (!bill) return err('找不到帳單，請聯絡管理員');
  if (bill.status === 'paid') return err('這張帳單已經繳清，不用再上傳');

  let proofPath: string | null = null;
  if (hasPhoto) {
    proofPath = `${unit.id}/${bill.period}/${Date.now()}.jpg`;
    const up = await db.storage.from('payment-proofs').upload(proofPath, photo, { contentType: photo.type });
    if (up.error) return err('截圖上傳失敗，請稍後再試', 500);
  }
  const proofText = [last5 && `後五碼：${last5}`, text].filter(Boolean).join('\n') || null;
  const row = { bill_id: bill.id, amount, proof_path: proofPath, proof_text: proofText };
  let ins = await db.from('payments').insert({ ...row, paid_on: paidOn });
  // 資料庫還沒加 paid_on 欄位時，仍要讓租客上傳成功（日期改用上傳日）
  if (ins.error?.message.includes('paid_on')) ins = await db.from('payments').insert(row);
  if (ins.error) return err('儲存失敗，請稍後再試', 500);
  await db.from('bills').update({ status: 'submitted' }).eq('id', bill.id).neq('status', 'paid');
  await db.from('audit_log').insert({ actor: null, action: 'payment.submitted', target: bill.id, after: { amount, paid_on: paidOn, by_tenant: tenant.id } });
  // 回應租客之後才推播，租客不用等 LINE
  after(() => notifyPaymentProof(db, {
    billId: bill.id, place: `${unit.building.name} ${unit.room_no}`, tenant: tenant.name, period: bill.period, amount, paidOn, last5,
    owed: bill.status === 'draft' ? null : bill.total - bill.paid_amount,
  }).catch((e) => console.error('payment proof notify failed', e)));
  return Response.json({ ok: true, amount });
}
