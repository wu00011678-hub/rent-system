import 'server-only';
import { createClient } from './supabase/server';

export interface BuildingRow {
  id: string; name: string; address_keyword: string; address?: string | null;
  bank_name: string | null; bank_code: string | null; bank_account: string | null; bank_account_holder: string | null;
}
export interface TenantRow {
  id: string; unit_id: string; name: string; phone_last4: string | null; line_user_id: string | null;
  line_status: 'active' | 'blocked'; is_primary_contact: boolean; is_manager_resident: boolean;
  has_subsidy: boolean; is_active: boolean; bound_at: string | null;
}
export interface LeaseRow { id: string; unit_id: string; start_date: string | null; end_date: string | null; status: string; renewal_status: string }
export interface BillRow {
  id: string; unit_id: string; period: string; rent: number; prev_reading: number | null; curr_reading: number | null;
  kwh: number | null; electricity: number; water_fee: number; carry_over: number; adjustment: number;
  total: number; paid_amount: number; status: string; note: string | null; reminders_paused: boolean;
  kind: 'regular' | 'move_in' | 'final'; deposit: number; prorate_note: string | null;
  deferred_until?: string | null; // 內部標註：約定延後繳納日
}
export interface UnitRow {
  id: string; building_id: string; room_no: string; type: 'room' | 'shop'; base_rent: number; status: string;
  tenants: TenantRow[]; leases: LeaseRow[];
}

export async function getBuildings(): Promise<BuildingRow[]> {
  const db = await createClient();
  const { data, error } = await db.from('buildings').select('*').order('name');
  if (error) throw new Error(error.message);
  return data as BuildingRow[];
}

/** 全部房間（含租客與合約），依棟別、房號排序。 */
export async function getUnits(): Promise<UnitRow[]> {
  const db = await createClient();
  const { data, error } = await db.from('units')
    .select('*, tenants(*), leases(id, unit_id, start_date, end_date, status, renewal_status)')
    .order('room_no');
  if (error) throw new Error(error.message);
  return data as UnitRow[];
}

export async function getBills(period: string): Promise<BillRow[]> {
  const db = await createClient();
  const { data, error } = await db.from('bills').select('*').eq('period', period);
  if (error) throw new Error(error.message);
  // 同月份同一間房可能有退租結清（final）與新租客入住首期各一張：總表每房一列，以新租客那張為準
  const rows = data as BillRow[];
  const open = new Set(rows.filter((b) => b.kind !== 'final').map((b) => b.unit_id));
  return rows.filter((b) => b.kind !== 'final' || !open.has(b.unit_id));
}

/** 房號排序：數字樓層在前（1B < 2A < 10A），店面最後。 */
export function compareRoom(a: string, b: string): number {
  const na = parseInt(a, 10), nb = parseInt(b, 10);
  if (Number.isNaN(na) !== Number.isNaN(nb)) return Number.isNaN(na) ? 1 : -1;
  if (na !== nb) return na - nb;
  return a.localeCompare(b);
}

/** 目前有效合約：狀態 active 中到期日最晚者。 */
export function activeLease(leases: LeaseRow[]): LeaseRow | undefined {
  return leases.filter((l) => l.status === 'active').sort((a, b) => (b.end_date ?? '').localeCompare(a.end_date ?? ''))[0];
}
