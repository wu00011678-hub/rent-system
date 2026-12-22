'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { createAdminClient } from '@/lib/supabase/admin';
import { taipeiToday } from '@/core/dates';
import { REVIEW_DAYS, addDays, parseParty, parseSignature } from '@/core/renewal';
import { HANDOVER_ITEMS, contractBody } from '@/core/lease-template';
import { BUCKET, finalizeRenewal, newToken, notifySigners, sha256 } from '@/lib/renewal';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const back = (unitId: string, q: string): never => { revalidatePath(`/units/${unitId}`); redirect(`/units/${unitId}?${q}#renewal`); };
const fail = (unitId: string, msg: string): never => back(unitId, `err=${encodeURIComponent(msg)}`);

/**
 * 建立線上續約書：甲方（管理員）先簽名 → 存全文快照與指紋 → LINE 通知所有在租租客。
 * 審閱期依 REVIEW_DAYS（目前 0＝收到即可簽）。
 */
export async function createRenewal(form: FormData) {
  const me = await requireAdmin();
  const unitId = str(form, 'unit_id');
  let start = str(form, 'start_date');
  const end = str(form, 'end_date');
  const rent = Number(str(form, 'rent').replace(/,/g, ''));
  const depositRaw = str(form, 'deposit').replace(/,/g, '');
  const deposit = depositRaw === '' ? null : Number(depositRaw);
  const landlord = str(form, 'landlord_name');
  const handover = form.getAll('handover').map(String).filter((n) => HANDOVER_ITEMS.some((i) => i.name === n));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) fail(unitId, '請填續約開始日與到期日');
  if (end <= start) fail(unitId, '到期日必須晚於開始日');
  if (!Number.isInteger(rent) || rent <= 0) fail(unitId, '月租金必須是正整數');
  if (deposit != null && (!Number.isInteger(deposit) || deposit < 0)) fail(unitId, '押金必須是整數');
  if (!landlord) fail(unitId, '請填出租人姓名');
  const landlordInfo = parseParty({ id_number: str(form, 'landlord_id'), phone: str(form, 'landlord_phone'), address: str(form, 'landlord_address') }, false);
  if (typeof landlordInfo === 'string') fail(unitId, `甲方資料：${landlordInfo}`);
  const sig = parseSignature(str(form, 'landlord_sig'));
  if (typeof sig === 'string') fail(unitId, `甲方簽名：${sig}`);

  const db = createAdminClient();
  const { data: unit } = await db.from('units').select('id, room_no, type, buildings(name, address)').eq('id', unitId).single();
  const building = unit?.buildings as unknown as { name: string; address: string | null } | undefined;
  if (unit && !building?.address) fail(unitId, `請先到「棟別」頁填寫${building?.name ?? '這棟'}的契約地址`);
  if (!unit) fail(unitId, '找不到房間');
  const { data: tenants } = await db.from('tenants').select('id, name, line_user_id').eq('unit_id', unitId).eq('is_active', true).order('is_primary_contact', { ascending: false });
  if (!tenants?.length) fail(unitId, '這間房沒有在租租客');
  const { data: old } = await db.from('leases').select('id, start_date, end_date, deposit').eq('unit_id', unitId).eq('status', 'active').maybeSingle();
  if (!old) fail(unitId, '這間房沒有有效合約，新租客請簽紙本合約');
  // 續約開始日一律接在目前合約到期隔天，前後合約不會有空檔或重疊
  if (old!.end_date) start = addDays(old!.end_date, 1);
  if (end <= start) fail(unitId, `續約開始日是 ${start}（目前合約到期隔天），到期日必須更晚`);
  const { data: open } = await db.from('lease_renewals').select('id').eq('unit_id', unitId).eq('status', 'sent');
  if (open?.length) fail(unitId, '這間房已有一份續約書等待簽名，請先取消');
  const { data: upcoming } = await db.from('leases').select('id').eq('unit_id', unitId).eq('status', 'upcoming');
  if (upcoming?.length) fail(unitId, '這間房已經有簽好、尚未開始的續約合約');
  const { data: due } = await db.from('settings').select('value').eq('key', 'due_day').maybeSingle();

  const today = taipeiToday();
  const reviewUntil = addDays(today, REVIEW_DAYS);
  const bodyReview = REVIEW_DAYS > 0 ? reviewUntil : null;
  const place = `${building!.name} ${unit!.room_no}`;
  // 押金沒變＝沿用原約已交付的押金，交付日寫原約開始日；有調整則寫續約開始日
  const sameDeposit = deposit == null || deposit === old!.deposit;
  const body = contractBody({
    landlordName: landlord, tenantNames: tenants!.map((t) => t.name), address: building!.address!, roomNo: unit!.room_no,
    isShop: unit!.type === 'shop', start, end, rent, dueDay: Number(due?.value ?? 10),
    deposit: deposit ?? old!.deposit, depositPaidBy: sameDeposit ? old!.start_date : start,
    handover, sentOn: today, reviewUntil: bodyReview,
  });

  const id = randomUUID();
  const sigPath = `${id}/landlord.png`;
  const up = await db.storage.from(BUCKET).upload(sigPath, sig as Uint8Array, { contentType: 'image/png' });
  if (up.error) fail(unitId, `簽名存檔失敗（${up.error.message}）。若是第一次使用，請確認已執行 06_lease_renewals.sql`);
  const row = {
    id, unit_id: unitId, old_lease_id: old!.id, start_date: start, end_date: end, rent, deposit: deposit ?? old!.deposit, extra_terms: null, handover, landlord_info: landlordInfo,
    landlord_name: landlord, body, body_sha256: sha256(body), landlord_sig_path: sigPath, landlord_signed_at: new Date().toISOString(),
    review_until: reviewUntil, access_token: newToken(), created_by: me.id,
  };
  const { error } = await db.from('lease_renewals').insert(row);
  if (error) fail(unitId, `建立失敗：${error.message}`);
  const { error: sErr } = await db.from('lease_renewal_signers').insert(tenants!.map((t) => ({ renewal_id: id, tenant_id: t.id, name: t.name })));
  if (sErr) { await db.from('lease_renewals').delete().eq('id', id); fail(unitId, `建立失敗：${sErr.message}`); }
  await db.from('leases').update({ renewal_status: 'renewing' }).eq('id', old!.id);
  await audit(db, me.id, 'lease.renewal_create', id, null, { unit_id: unitId, start, end, rent, deposit, landlord, body_sha256: row.body_sha256 });
  const sent = await notifySigners(db, row, place, false);
  back(unitId, `ok=renewal&sent=${sent}`);
}

/** 取消尚未簽完的續約書（例如內容要改）：租客的連結會顯示已取消。 */
export async function cancelRenewal(form: FormData) {
  const me = await requireAdmin();
  const id = str(form, 'renewal_id'), unitId = str(form, 'unit_id');
  const db = createAdminClient();
  const { data } = await db.from('lease_renewals').update({ status: 'cancelled' }).eq('id', id).eq('status', 'sent').select('id');
  if (!data?.length) fail(unitId, '這份續約書已經簽完或已取消');
  await audit(db, me.id, 'lease.renewal_cancel', id, { status: 'sent' }, { status: 'cancelled' });
  back(unitId, 'ok=1');
}

/** 再傳一次 LINE 通知給還沒簽的人。 */
export async function remindRenewal(form: FormData) {
  await requireAdmin();
  const id = str(form, 'renewal_id'), unitId = str(form, 'unit_id');
  const db = createAdminClient();
  const { data: r } = await db.from('lease_renewals').select('id, unit_id, review_until, status, units(room_no, buildings(name))').eq('id', id).single();
  if (!r || r.status !== 'sent') fail(unitId, '這份續約書已經簽完或已取消');
  const u = r!.units as unknown as { room_no: string; buildings: { name: string } };
  const sent = await notifySigners(db, r!, `${u.buildings.name} ${u.room_no}`);
  back(unitId, `ok=remind&sent=${sent}`);
}

/** 全員已簽但 PDF 產生失敗時，手動重試。 */
export async function retryFinalize(form: FormData) {
  await requireAdmin();
  const id = str(form, 'renewal_id'), unitId = str(form, 'unit_id');
  try { await finalizeRenewal(createAdminClient(), id); } catch (e) { fail(unitId, `產生 PDF 失敗：${e instanceof Error ? e.message : e}`); }
  back(unitId, 'ok=1');
}
