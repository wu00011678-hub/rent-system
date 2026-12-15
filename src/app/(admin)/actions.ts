'use server';
import { revalidatePath } from 'next/cache';
import { requireAdmin, requireOwner } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

/** 管理員手動輸入手機後四碼（租客端不能改）。空白 = 清除。 */
export async function setPhoneLast4(form: FormData) {
  const me = await requireAdmin();
  const id = str(form, 'tenant_id');
  const raw = str(form, 'phone_last4').normalize('NFKC');
  const value = raw === '' ? null : raw;
  if (value !== null && !/^\d{4}$/.test(value)) throw new Error('手機後四碼必須是 4 位數字');
  const db = await createClient();
  const { data: before } = await db.from('tenants').select('phone_last4').eq('id', id).single();
  const { error } = await db.from('tenants').update({ phone_last4: value }).eq('id', id);
  if (error) throw new Error(error.message);
  await audit(createAdminClient(), me.id, 'tenant.phone_last4', id, before, { phone_last4: value });
  revalidatePath('/tenants');
  revalidatePath('/');
}

/** 解除 LINE 綁定：租客需重新傳綁定文字。 */
export async function unbindLine(form: FormData) {
  const me = await requireAdmin();
  const id = str(form, 'tenant_id');
  const db = await createClient();
  const { data: before } = await db.from('tenants').select('line_user_id, bound_at').eq('id', id).single();
  const { error } = await db.from('tenants').update({ line_user_id: null, bound_at: null, line_status: 'active' }).eq('id', id);
  if (error) throw new Error(error.message);
  await audit(createAdminClient(), me.id, 'tenant.unbind_line', id, before, { line_user_id: null });
  revalidatePath('/tenants');
}

/** 設定主要聯絡人：同房只能一位。 */
export async function setPrimaryContact(form: FormData) {
  const me = await requireAdmin();
  const id = str(form, 'tenant_id'), unitId = str(form, 'unit_id');
  const db = await createClient();
  const { error: e1 } = await db.from('tenants').update({ is_primary_contact: false }).eq('unit_id', unitId);
  const { error: e2 } = await db.from('tenants').update({ is_primary_contact: true }).eq('id', id);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);
  await audit(createAdminClient(), me.id, 'tenant.primary_contact', id, null, { unit_id: unitId });
  revalidatePath('/tenants');
}

/** 棟別收款帳戶：只限擁有者，需二次確認並寫入審計（規格 4.10）。 */
export async function updateBankAccount(form: FormData) {
  const me = await requireOwner();
  if (form.get('confirm') !== 'yes') throw new Error('請勾選確認後再儲存');
  const id = str(form, 'building_id');
  const account = str(form, 'bank_account').replace(/\s+/g, '');
  if (account && !/^[0-9-]+$/.test(account)) throw new Error('帳號只允許數字與連字號');
  const bankCode = str(form, 'bank_code');
  if (bankCode && !/^\d{3,7}$/.test(bankCode)) throw new Error('銀行代碼應為 3 碼數字（可含分行 7 碼）');
  const next = {
    bank_name: str(form, 'bank_name') || null, bank_code: bankCode || null,
    bank_account: account || null, bank_account_holder: str(form, 'bank_account_holder') || null,
  };
  const db = await createClient();
  const { data: before } = await db.from('buildings').select('bank_name, bank_code, bank_account, bank_account_holder').eq('id', id).single();
  const { error } = await db.from('buildings').update(next).eq('id', id);
  if (error) throw new Error(error.message);
  await audit(createAdminClient(), me.id, 'building.bank_account', id, before, next);
  // TODO 第二期：推播通知所有擁有者（規格 4.10）
  revalidatePath('/buildings');
  revalidatePath('/');
}

/** 分樓層收款帳戶（例：北成路 3–4 樓另一本）：只限擁有者，需二次確認並寫入審計。不勾樓層或帳號空白 = 取消。 */
export async function updateFloorBankAccount(form: FormData) {
  const me = await requireOwner();
  if (form.get('confirm') !== 'yes') throw new Error('請勾選確認後再儲存');
  const id = str(form, 'building_id');
  const floors = [...new Set(form.getAll('floors').map((f) => Number(f)).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  const account = str(form, 'bank_account').replace(/\s+/g, '');
  if (account && !/^[0-9-]+$/.test(account)) throw new Error('帳號只允許數字與連字號');
  const bankCode = str(form, 'bank_code');
  if (bankCode && !/^\d{3,7}$/.test(bankCode)) throw new Error('銀行代碼應為 3 碼數字（可含分行 7 碼）');
  const db = await createClient();
  const { data: before } = await db.from('floor_bank_accounts').select('floors, bank_name, bank_code, bank_account, bank_account_holder').eq('building_id', id).maybeSingle();
  let next: Record<string, unknown> | null = null;
  if (floors.length && account) {
    next = {
      building_id: id, floors, bank_name: str(form, 'bank_name') || null, bank_code: bankCode || null,
      bank_account: account, bank_account_holder: str(form, 'bank_account_holder') || null, updated_at: new Date().toISOString(),
    };
    const { error } = await db.from('floor_bank_accounts').upsert(next, { onConflict: 'building_id' });
    if (error) throw new Error(error.message);
  } else {
    const { error } = await db.from('floor_bank_accounts').delete().eq('building_id', id);
    if (error) throw new Error(error.message);
  }
  await audit(createAdminClient(), me.id, 'building.floor_bank_account', id, before, next);
  revalidatePath('/buildings');
  revalidatePath('/');
}

/** 契約地址（線上續約契約第一條）：只限擁有者。 */
export async function updateBuildingAddress(form: FormData) {
  const me = await requireOwner();
  const id = str(form, 'building_id'), address = str(form, 'address').slice(0, 200);
  const db = await createClient();
  const { data: before } = await db.from('buildings').select('address').eq('id', id).single();
  const { error } = await db.from('buildings').update({ address: address || null }).eq('id', id);
  if (error) throw new Error(error.message.includes('address') ? '請先在 Supabase 執行 07_contract_template.sql' : error.message);
  await audit(createAdminClient(), me.id, 'building.address', id, before, { address });
  revalidatePath('/buildings');
}

const SETTING_PARSERS: Record<string, (v: string) => unknown> = {
  electric_rate: (v) => positive(v),
  water_rate: (v) => (v === '' ? null : positive(v)),
  reminder_days: (v) => intList(v, 1, 28),
  lease_alert_days: (v) => intList(v, 1, 365),
  water_reading_months: (v) => intList(v, 1, 12),
  line_push_monthly_cap: (v) => positive(v),
  low_priority_cap: (v) => positive(v),
  due_day: (v) => intList(v, 1, 28)[0],
};
function positive(v: string) { const n = Number(v); if (!(n > 0)) throw new Error(`數值不正確：${v}`); return n; }
function intList(v: string, min: number, max: number) {
  const xs = v.split(/[,，\s]+/).filter(Boolean).map(Number);
  if (!xs.length || xs.some((x) => !Number.isInteger(x) || x < min || x > max)) throw new Error(`請輸入 ${min}–${max} 的整數，以逗號分隔`);
  return xs;
}

/** 營運參數（擁有者）。 */
export async function updateSetting(form: FormData) {
  const me = await requireOwner();
  const key = str(form, 'key');
  const parse = SETTING_PARSERS[key];
  if (!parse) throw new Error('不支援的設定');
  const value = parse(str(form, 'value'));
  const db = await createClient();
  const { data: before } = await db.from('settings').select('value').eq('key', key).maybeSingle();
  const { error } = await db.from('settings').upsert({ key, value });
  if (error) throw new Error(error.message);
  await audit(createAdminClient(), me.id, 'settings.update', key, before?.value ?? null, value);
  revalidatePath('/settings');
}

/** 店面上期水表度數：上線時由管理員輸入一次（規格 4.11）。 */
export async function setInitialWaterReading(form: FormData) {
  const me = await requireAdmin();
  const unitId = str(form, 'unit_id'), period = str(form, 'period');
  const reading = Number(str(form, 'reading'));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('月份格式為 YYYY-MM');
  if (!(reading >= 0)) throw new Error('度數不正確');
  const db = await createClient();
  const { error } = await db.from('meter_readings').insert({ unit_id: unitId, period, meter_type: 'water', reading, confirmed: true });
  if (error) throw new Error(error.message);
  await audit(createAdminClient(), me.id, 'meter.initial_water', unitId, null, { period, reading });
  revalidatePath('/settings');
}
