import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';

export interface PaymentMark { date: string; amount: number; proof_path: string | null }

/** 每張帳單的租客匯款回報（台北日期、金額、截圖路徑），依時間排序。遲繳時仍記在原月份帳單，日期讓管理員對存摺。 */
export async function paymentMarks(db: SupabaseClient, billIds: string[]): Promise<Map<string, PaymentMark[]>> {
  const out = new Map<string, PaymentMark[]>();
  if (!billIds.length) return out;
  const { data } = await db.from('payments').select('bill_id, amount, proof_path, submitted_at').in('bill_id', billIds).order('submitted_at');
  for (const p of (data ?? []) as { bill_id: string; amount: number; proof_path: string | null; submitted_at: string }[]) {
    out.set(p.bill_id, [...(out.get(p.bill_id) ?? []), { date: taipeiToday(new Date(p.submitted_at)), amount: p.amount, proof_path: p.proof_path }]);
  }
  return out;
}
