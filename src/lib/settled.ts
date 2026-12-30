import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { paidDate } from '@/core/paid-on';
import { settledPayments, type ConfirmEvent, type ProofRow, type Settled, type SettledBill } from '@/core/settled';

/** since（含）之後確認收款的補繳紀錄；用 service role 查詢，呼叫端先檢查權限。 */
export async function settledSince(db: SupabaseClient, since: string): Promise<Settled[]> {
  const { data: events, error } = await db.from('audit_log').select('action, target, at, before, after')
    .in('action', ['bill.payment_confirmed', 'bill.period_marked_paid']).gte('at', since).order('at', { ascending: false });
  if (error) throw new Error(`settled: ${error.message}`);
  const es = (events ?? []) as ConfirmEvent[];
  const ids = new Set<string>();
  for (const e of es) {
    if (e.action === 'bill.payment_confirmed') ids.add(e.target);
    else if (Array.isArray(e.before)) for (const b of e.before as { id: string }[]) ids.add(b.id);
  }
  if (!ids.size) return [];
  const [b, p] = await Promise.all([
    db.from('bills').select('*').in('id', [...ids]),
    db.from('payments').select('*').in('bill_id', [...ids]),
  ]);
  if (b.error || p.error) throw new Error(`settled: ${(b.error ?? p.error)!.message}`);
  return settledPayments(es, (b.data ?? []) as SettledBill[], (p.data ?? []) as ProofRow[], (iso) => taipeiToday(new Date(iso)), paidDate);
}
