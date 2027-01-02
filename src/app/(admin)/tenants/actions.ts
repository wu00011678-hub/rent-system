'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { linkLeaseTenants } from '@/lib/lease-tenants';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const dateOf = (f: FormData, k: string) => { const v = str(f, k); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };
const intOf = (f: FormData, k: string) => { const v = str(f, k).replace(/,/g, ''); if (v === '') return null; const n = Number(v); return Number.isInteger(n) && n >= 0 ? n : NaN; };
const page = (tenantId: string) => `/tenants/${tenantId}`;
const fail = (tenantId: string, msg: string): never => redirect(`${page(tenantId)}?err=${encodeURIComponent(msg)}`);
const finish = (tenantId: string, unitId: string | null, ok: string): never => {
  revalidatePath(page(tenantId)); if (unitId) revalidatePath(`/units/${unitId}`);
  redirect(`${page(tenantId)}?ok=${ok}`);
};

/** 共用：讀取並檢查合約表單欄位。 */
function leaseFields(form: FormData, tenantId: string) {
  const start = dateOf(form, 'start_date'), end = dateOf(form, 'end_date');
  const rent = intOf(form, 'rent'), deposit = intOf(form, 'deposit');
  if (!start || !end) fail(tenantId, '請填合約開始日與到期日');
  if (end! <= start!) fail(tenantId, '到期日必須晚於開始日');
  if (rent == null || Number.isNaN(rent)) fail(tenantId, '請填月租金（整數）');
  if (Number.isNaN(deposit as number)) fail(tenantId, '押金必須是整數');
  return { start_date: start!, end_date: end!, rent: rent!, deposit, note: str(form, 'note') || null };
}

/** 補登系統上線前的舊合約：記為「已結束」，掛在這位租客名下。 */
export async function backfillLease(form: FormData) {
  const me = await requireAdmin();
  const tenantId = str(form, 'tenant_id');
  const row = leaseFields(form, tenantId);
  const db = await createClient();
  const { data: tenant } = await db.from('tenants').select('id, unit_id').eq('id', tenantId).single();
  if (!tenant) fail(tenantId, '找不到租客');
  const ins = await db.from('leases').insert({ ...row, unit_id: tenant!.unit_id, status: 'ended', note: row.note ?? '補登（系統上線前的合約）' }).select('id').single();
  if (ins.error) fail(tenantId, `補登失敗：${ins.error.message}`);
  const link = await db.from('lease_tenants').insert({ lease_id: ins.data!.id, tenant_id: tenantId });
  if (link.error) {
    await db.from('leases').delete().eq('id', ins.data!.id);
    fail(tenantId, `補登失敗：請先在 Supabase SQL Editor 執行 10_lease_tenants.sql（${link.error.message}）`);
  }
  await audit(createAdminClient(), me.id, 'lease.backfill', ins.data!.id, null, { ...row, tenant_id: tenantId });
  finish(tenantId, tenant!.unit_id, 'added');
}

/** 更正歷史中任一份合約的日期、租金、押金、備註。生效中的合約一併更新房間租金。 */
export async function updateHistoryLease(form: FormData) {
  const me = await requireAdmin();
  const tenantId = str(form, 'tenant_id'), leaseId = str(form, 'lease_id');
  const next = leaseFields(form, tenantId);
  const db = await createClient();
  const { data: before } = await db.from('leases').select('unit_id, start_date, end_date, rent, deposit, note, status').eq('id', leaseId).single();
  if (!before) fail(tenantId, '找不到這份合約');
  const { error } = await db.from('leases').update(next).eq('id', leaseId);
  if (error) fail(tenantId, `儲存失敗：${error.message}`);
  if (before!.status === 'active') await db.from('units').update({ base_rent: next.rent }).eq('id', before!.unit_id);
  await audit(createAdminClient(), me.id, 'lease.update', leaseId, before, next);
  finish(tenantId, before!.unit_id, 'saved');
}

/** 一鍵銜接：把這份合約的開始日改成上一份合約到期日的隔天。 */
export async function alignLeaseStart(form: FormData) {
  const me = await requireAdmin();
  const tenantId = str(form, 'tenant_id'), leaseId = str(form, 'lease_id');
  const start = dateOf(form, 'start_date');
  if (!start) fail(tenantId, '日期格式不正確');
  const db = await createClient();
  const { data: before } = await db.from('leases').select('unit_id, start_date, end_date').eq('id', leaseId).single();
  if (!before) fail(tenantId, '找不到這份合約');
  if (before!.end_date && before!.end_date <= start!) fail(tenantId, `改成 ${start} 開始會晚於這份合約的到期日，請直接修改日期`);
  const { error } = await db.from('leases').update({ start_date: start }).eq('id', leaseId);
  if (error) fail(tenantId, `儲存失敗：${error.message}`);
  await audit(createAdminClient(), me.id, 'lease.align_start', leaseId, { start_date: before!.start_date }, { start_date: start });
  finish(tenantId, before!.unit_id, 'aligned');
}

/** 刪除補登錯的舊合約（只限已結束的；有退租結算或線上續約紀錄的不能刪）。 */
export async function deleteHistoryLease(form: FormData) {
  const me = await requireAdmin();
  const tenantId = str(form, 'tenant_id'), leaseId = str(form, 'lease_id');
  const db = await createClient();
  const { data: before } = await db.from('leases').select('*').eq('id', leaseId).single();
  if (!before) fail(tenantId, '找不到這份合約');
  if (before!.status === 'active' || before!.status === 'upcoming') fail(tenantId, '生效中或已簽未開始的合約不能刪除');
  const { error } = await db.from('leases').delete().eq('id', leaseId);
  if (error) fail(tenantId, '這份合約有退租結算或線上續約紀錄，不能刪除；日期錯了請直接修改');
  await audit(createAdminClient(), me.id, 'lease.delete', leaseId, before, null);
  finish(tenantId, before!.unit_id, 'deleted');
}

/** 把房間裡沒對上的合約掛到這位租客名下（舊資料自動對應不到時用）。 */
export async function claimLease(form: FormData) {
  await requireAdmin();
  const tenantId = str(form, 'tenant_id'), leaseId = str(form, 'lease_id');
  const db = await createClient();
  const { data: lease } = await db.from('leases').select('unit_id').eq('id', leaseId).single();
  await linkLeaseTenants(db, [leaseId], [tenantId]);
  finish(tenantId, lease?.unit_id ?? null, 'saved');
}
