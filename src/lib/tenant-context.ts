import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { verifyLiffIdToken } from './line/verify-id-token';
import { createAdminClient } from './supabase/admin';

export interface TenantContext {
  db: SupabaseClient;
  tenant: { id: string; name: string; unit_id: string };
  unit: { id: string; room_no: string; type: 'room' | 'shop'; base_rent: number; building: { name: string; bank_name: string | null; bank_code: string | null; bank_account: string | null; bank_account_holder: string | null } };
  period: string; today: string;
}

/** LIFF API 共用：驗證 ID Token → 找出已綁定的在租租客與房間。失敗回傳 null。 */
export async function tenantFromRequest(req: Request): Promise<TenantContext | null> {
  const auth = req.headers.get('authorization');
  const userId = await verifyLiffIdToken(auth?.startsWith('Bearer ') ? auth.slice(7) : null);
  if (!userId) return null;
  const db = createAdminClient();
  const { data } = await db.from('tenants')
    .select('id, name, unit_id, units(id, room_no, type, base_rent, buildings(name, bank_name, bank_code, bank_account, bank_account_holder))')
    .eq('line_user_id', userId).eq('is_active', true).maybeSingle();
  if (!data) return null;
  const u = data.units as unknown as Omit<TenantContext['unit'], 'building'> & { buildings: TenantContext['unit']['building'] };
  const today = taipeiToday();
  return {
    db, tenant: { id: data.id, name: data.name, unit_id: data.unit_id },
    unit: { id: u.id, room_no: u.room_no, type: u.type, base_rent: u.base_rent, building: u.buildings },
    period: today.slice(0, 7), today,
  };
}

/** 上期電表度數：前一張有本期度數的帳單，否則最近一筆已確認的電表紀錄。 */
export async function previousReading(db: SupabaseClient, unitId: string, period: string): Promise<number | null> {
  const { data: bill } = await db.from('bills').select('curr_reading').eq('unit_id', unitId).lt('period', period)
    .not('curr_reading', 'is', null).order('period', { ascending: false }).limit(1).maybeSingle();
  if (bill?.curr_reading != null) return Number(bill.curr_reading);
  const { data: m } = await db.from('meter_readings').select('reading').eq('unit_id', unitId).eq('meter_type', 'electric')
    .lt('period', period).order('period', { ascending: false }).limit(1).maybeSingle();
  return m ? Number(m.reading) : null;
}

export async function getSetting<T>(db: SupabaseClient, key: string, fallback: T): Promise<T> {
  const { data } = await db.from('settings').select('value').eq('key', key).maybeSingle();
  return (data?.value ?? fallback) as T;
}
