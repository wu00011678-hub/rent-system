import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { billRentWithFee, cotenantFeeDue } from '@/core/cotenant';

/** 這間房目前每月要收的共同承租人加價（只有一位租客＝0；欄位還沒建立也視為 0）。 */
export async function unitCotenantFee(db: SupabaseClient, unitId: string): Promise<number> {
  const [{ data: u }, { count }] = await Promise.all([
    db.from('units').select('*').eq('id', unitId).maybeSingle(),
    db.from('tenants').select('id', { count: 'exact', head: true }).eq('unit_id', unitId).eq('is_active', true),
  ]);
  return cotenantFeeDue(u?.cotenant_fee, count ?? 0);
}

/** 把加價套用到本月還沒繳的帳單。帳單不存在、核對中或已繳則不動，回傳 null。 */
export async function applyFeeToCurrentBill(db: SupabaseClient, unitId: string) {
  const [{ data: bill }, { data: lease }, { data: unit }, fee] = await Promise.all([
    db.from('bills').select('id, kind, due_date, rent, total').eq('unit_id', unitId).eq('period', taipeiToday().slice(0, 7)).neq('kind', 'final').in('status', ['draft', 'issued']).maybeSingle(),
    db.from('leases').select('rent').eq('unit_id', unitId).eq('status', 'active').order('end_date', { ascending: false }).limit(1).maybeSingle(),
    db.from('units').select('base_rent').eq('id', unitId).single(),
    unitCotenantFee(db, unitId),
  ]);
  if (!bill) return null;
  const rent = billRentWithFee(bill, lease?.rent ?? unit?.base_rent ?? 0, fee);
  const after = { rent, total: bill.total - bill.rent + rent };
  const { data, error } = await db.from('bills').update(after).eq('id', bill.id).in('status', ['draft', 'issued']).select('id');
  if (error) throw new Error(error.message);
  return data?.length ? { id: bill.id as string, before: { rent: bill.rent, total: bill.total }, after } : null;
}
