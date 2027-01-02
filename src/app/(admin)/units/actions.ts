'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { createClient } from '@/lib/supabase/server';
import { applyFeeToCurrentBill } from '@/lib/cotenant';
import { createAdminClient } from '@/lib/supabase/admin';

/** 一間房最多同時幾位在租租客（現有資料最多 2 位共同承租人）。 */
const MAX_TENANTS_PER_UNIT = 2;

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const date = (f: FormData, k: string) => { const v = str(f, k); if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('日期格式不正確'); return v || null; };
const NO_COL = '加價欄位尚未建立，請先在 Supabase SQL Editor 執行 14_cotenant_fee.sql';
const int = (f: FormData, k: string) => { const v = str(f, k).replace(/,/g, ''); if (v === '') return null; const n = Number(v); if (!Number.isInteger(n) || n < 0) throw new Error('金額必須是整數'); return n; };
const phone = (f: FormData) => { const v = str(f, 'phone_last4').normalize('NFKC'); if (v && !/^\d{4}$/.test(v)) throw new Error('手機後四碼必須是 4 位數字'); return v || null; };
/** 可預期的錯誤：回到房間頁顯示紅字訊息，而不是錯誤頁。 */
const fail = (unitId: string, msg: string): never => redirect(`/units/${unitId}?err=${encodeURIComponent(msg)}`);
const done = (unitId: string) => { revalidatePath(`/units/${unitId}`); revalidatePath('/tenants'); revalidatePath('/bills'); revalidatePath('/'); redirect(`/units/${unitId}?ok=1`); };

/** 修改租客基本資料（姓名、補助、管理員住戶）。 */
export async function updateTenant(form: FormData) {
  const me = await requireAdmin();
  const id = str(form, 'tenant_id'), unitId = str(form, 'unit_id');
  const name = str(form, 'name');
  if (!name) throw new Error('姓名不能空白');
  const next = { name, has_subsidy: form.get('has_subsidy') === 'on', is_manager_resident: form.get('is_manager_resident') === 'on' };
  const db = await createClient();
  const { data: before } = await db.from('tenants').select('name, has_subsidy, is_manager_resident').eq('id', id).single();
  const { error } = await db.from('tenants').update(next).eq('id', id);
  if (error) throw new Error(error.message);
  await audit(createAdminClient(), me.id, 'tenant.update', id, before, next);
  done(unitId);
}

/**
 * 退租（規格 4.1）：停用租客；預設立即清除手機後四碼並解除 LINE 綁定，
 * 選「稍後處理」則保留並列入總覽待辦。房間最後一位租客退租時，合約標為結束、房間改為空房。
 */
export async function moveOutTenant(form: FormData) {
  const me = await requireAdmin();
  const id = str(form, 'tenant_id'), unitId = str(form, 'unit_id');
  const clearNow = form.get('clear_now') === 'on';
  const db = await createClient();
  const { data: before } = await db.from('tenants').select('*').eq('id', id).single();
  const patch: Record<string, unknown> = { is_active: false, is_primary_contact: false };
  if (clearNow) Object.assign(patch, { phone_last4: null, line_user_id: null, bound_at: null });
  const { error } = await db.from('tenants').update(patch).eq('id', id);
  if (error) throw new Error(error.message);

  const { data: remaining } = await db.from('tenants').select('id, is_primary_contact').eq('unit_id', unitId).eq('is_active', true);
  if (!remaining?.length) {
    await db.from('leases').update({ status: 'ended' }).eq('unit_id', unitId).eq('status', 'active');
    await db.from('leases').update({ status: 'terminated' }).eq('unit_id', unitId).eq('status', 'upcoming'); // 已簽好但未開始的續約
    await createAdminClient().from('lease_renewals').update({ status: 'cancelled' }).eq('unit_id', unitId).eq('status', 'sent');
    await db.from('units').update({ status: 'vacant' }).eq('id', unitId);
  } else if (!remaining.some((t) => t.is_primary_contact)) {
    await db.from('tenants').update({ is_primary_contact: true }).eq('id', remaining[0]!.id); // 自動遞補主要聯絡人
  }
  await audit(createAdminClient(), me.id, 'tenant.move_out', id, before, { ...patch, unit_emptied: !remaining?.length });
  done(unitId);
}

/** 稍後處理的退租租客：補做清除。 */
export async function clearFormerTenant(form: FormData) {
  const me = await requireAdmin();
  const id = str(form, 'tenant_id'), unitId = str(form, 'unit_id');
  const db = await createClient();
  const { error } = await db.from('tenants').update({ phone_last4: null, line_user_id: null, bound_at: null }).eq('id', id).eq('is_active', false);
  if (error) throw new Error(error.message);
  await audit(createAdminClient(), me.id, 'tenant.clear_binding', id, null, { phone_last4: null, line_user_id: null });
  done(unitId);
}

const feeOf = (form: FormData, unitId: string): number => {
  const v = str(form, 'cotenant_fee').replace(/,/g, '');
  if (!/^\d{0,6}$/.test(v)) fail(unitId, '加價金額必須是整數');
  return Number(v || 0);
};

/** 加價「從本月開始」：當月帳單還沒繳才改，改完回房間頁顯示新的金額。 */
async function applyThisMonth(actor: string, unitId: string) {
  const r = await applyFeeToCurrentBill(await createClient(), unitId);
  if (!r) fail(unitId, '加價已儲存，但本月帳單已在核對或已繳清，沒有更改；下個月帳單起會計入');
  await audit(createAdminClient(), actor, 'bill.cotenant_fee', r!.id, r!.before, r!.after);
}

/** 修改共同承租人每月加價。 */
export async function updateCotenantFee(form: FormData) {
  const me = await requireAdmin();
  const unitId = str(form, 'unit_id');
  const fee = feeOf(form, unitId);
  const db = await createClient();
  const { data: before } = await db.from('units').select('cotenant_fee').eq('id', unitId).maybeSingle();
  const { error } = await db.from('units').update({ cotenant_fee: fee }).eq('id', unitId);
  if (error) fail(unitId, NO_COL);
  await audit(createAdminClient(), me.id, 'unit.cotenant_fee', unitId, before, { cotenant_fee: fee });
  if (str(form, 'fee_from') === 'this') await applyThisMonth(me.id, unitId);
  done(unitId);
}

/** 新增租客（新入住或共同承租人）。房間若沒有在租的人，此人自動成為主要聯絡人。 */
export async function addTenant(form: FormData) {
  const me = await requireAdmin();
  const unitId = str(form, 'unit_id'), name = str(form, 'name');
  if (!name) throw new Error('姓名不能空白');
  const db = await createClient();
  const { data: active } = await db.from('tenants').select('id, name').eq('unit_id', unitId).eq('is_active', true);
  if ((active?.length ?? 0) >= MAX_TENANTS_PER_UNIT) {
    fail(unitId, `這間房已有 ${active!.length} 位租客，最多 ${MAX_TENANTS_PER_UNIT} 位。換租客請先辦理舊租客退租。`);
  }
  if (active?.some((t) => t.name === name)) fail(unitId, `這間房已經有 ${name}，不用重複新增`);
  if (active?.length && form.get('confirm_cotenant') !== 'on') fail(unitId, '這間房已有租客，請勾選確認是加入共同承租人');
  const fee = feeOf(form, unitId);
  if (active?.length) {
    const { error: fErr } = await db.from('units').update({ cotenant_fee: fee }).eq('id', unitId);
    if (fErr) fail(unitId, NO_COL);
  }
  const row = {
    unit_id: unitId, name, phone_last4: phone(form), has_subsidy: form.get('has_subsidy') === 'on',
    is_primary_contact: !active?.length, is_active: true,
  };
  const { data, error } = await db.from('tenants').insert(row).select('id').single();
  if (error) throw new Error(error.message);
  await db.from('units').update({ status: 'occupied' }).eq('id', unitId);
  await audit(createAdminClient(), me.id, 'tenant.create', data.id, null, active?.length ? { ...row, cotenant_fee: fee } : row);
  if (active?.length && str(form, 'fee_from') === 'this') await applyThisMonth(me.id, unitId);
  done(unitId);
}

/** 新合約（新入住或續約）：舊的有效合約標為結束並保留歷史（規格 4.5），房間基本租金同步更新。 */
export async function addLease(form: FormData) {
  const me = await requireAdmin();
  const unitId = str(form, 'unit_id');
  const start = date(form, 'start_date'), end = date(form, 'end_date'), rent = int(form, 'rent');
  if (!start || !end || rent == null) throw new Error('請填合約開始日、到期日與租金');
  if (end <= start) throw new Error('到期日必須晚於開始日');
  const db = await createClient();
  const { data: old } = await db.from('leases').select('id, end_date, rent').eq('unit_id', unitId).eq('status', 'active');
  if (old?.length) {
    const { error } = await db.from('leases').update({ status: 'ended' }).eq('unit_id', unitId).eq('status', 'active');
    if (error) throw new Error(error.message);
  }
  const row = { unit_id: unitId, start_date: start, end_date: end, rent, deposit: int(form, 'deposit'), note: str(form, 'note') || null };
  const { data, error } = await db.from('leases').insert(row).select('id').single();
  if (error) throw new Error(error.message);
  await db.from('units').update({ base_rent: rent, status: 'occupied' }).eq('id', unitId);
  await audit(createAdminClient(), me.id, 'lease.create', data.id, old ?? null, row);
  done(unitId);
}

/** 修改目前合約（打錯日期或金額時更正）。 */
export async function updateLease(form: FormData) {
  const me = await requireAdmin();
  const id = str(form, 'lease_id'), unitId = str(form, 'unit_id');
  const start = date(form, 'start_date'), end = date(form, 'end_date'), rent = int(form, 'rent');
  if (!start || !end || rent == null) throw new Error('請填合約開始日、到期日與租金');
  const next = { start_date: start, end_date: end, rent, deposit: int(form, 'deposit'), note: str(form, 'note') || null };
  const db = await createClient();
  const { data: before } = await db.from('leases').select('start_date, end_date, rent, deposit, note').eq('id', id).single();
  const { error } = await db.from('leases').update(next).eq('id', id);
  if (error) throw new Error(error.message);
  await db.from('units').update({ base_rent: rent }).eq('id', unitId);
  await audit(createAdminClient(), me.id, 'lease.update', id, before, next);
  done(unitId);
}
