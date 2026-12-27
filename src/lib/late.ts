import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { frequentLate, LATE_FROM_PERIOD, LATE_WINDOW_MONTHS, lateMonths, shiftPeriod, type LateBill } from '@/core/late';
import { paymentMarks } from './payment-dates';

export interface EarlierUnpaid { id: string; period: string; status: string; owed: number; deferred_until?: string | null }

/**
 * 某月份之前、到現在還沒繳清的帳單（依房間，由舊到新）。
 * 暫停提醒的（照舊方式收款）不列；沒延後的短繳差額已併入下個月帳單，也不列，避免看起來像兩筆。
 */
export async function earlierUnpaid(db: SupabaseClient, period: string): Promise<Map<string, EarlierUnpaid[]>> {
  const { data, error } = await db.from('bills').select('*').lt('period', period).in('status', ['draft', 'issued', 'partial']).neq('kind', 'final').order('period');
  if (error) throw new Error(`earlier bills: ${error.message}`);
  const out = new Map<string, EarlierUnpaid[]>();
  for (const b of data ?? []) {
    if (!b.deferred_until && (b.reminders_paused || b.status === 'partial')) continue;
    out.set(b.unit_id, [...(out.get(b.unit_id) ?? []), { id: b.id, period: b.period, status: b.status, owed: b.total - b.paid_amount, deferred_until: b.deferred_until }]);
  }
  return out;
}

/** 經常遲繳的房間 → 遲繳月份。只給管理者看。 */
export async function frequentLateUnits(db: SupabaseClient, today = taipeiToday()): Promise<Map<string, string[]>> {
  const period = today.slice(0, 7);
  const from = [shiftPeriod(period, 1 - LATE_WINDOW_MONTHS), LATE_FROM_PERIOD].sort().at(-1)!;
  if (period < from) return new Map();
  // select *：資料庫還沒加 deferred_until 欄位時也能運作
  const [{ data: bills, error }, { data: moveOuts }, { data: left }] = await Promise.all([
    db.from('bills').select('*').gte('period', from).lte('period', period),
    db.from('move_outs').select('unit_id, move_out_date'),
    db.from('audit_log').select('target, at').eq('action', 'tenant.move_out').contains('after', { unit_emptied: true }),
  ]);
  if (error) throw new Error(`late bills: ${error.message}`);
  const rows = (bills ?? []) as LateBill[];

  // 換過租客的房間：前一位的紀錄不算在新租客頭上
  const turnover = new Map<string, string>();
  const mark = (unitId: string, p: string) => { if (p > (turnover.get(unitId) ?? '')) turnover.set(unitId, p); };
  for (const m of (moveOuts ?? []) as { unit_id: string; move_out_date: string }[]) mark(m.unit_id, m.move_out_date.slice(0, 7));
  for (const b of rows) if (b.kind === 'move_in') mark(b.unit_id, b.period);
  const leftAt = new Map(((left ?? []) as { target: string; at: string }[]).map((l) => [l.target, taipeiToday(new Date(l.at)).slice(0, 7)]));
  if (leftAt.size) {
    const { data: ts } = await db.from('tenants').select('id, unit_id').in('id', [...leftAt.keys()]);
    for (const t of (ts ?? []) as { id: string; unit_id: string }[]) mark(t.unit_id, leftAt.get(t.id)!);
  }

  const marks = await paymentMarks(db, rows.map((b) => b.id));
  const lastPaidOn = new Map([...marks].map(([id, ms]) => [id, ms.at(-1)!.date]));
  return frequentLate(lateMonths({ today, bills: rows, lastPaidOn, turnover }));
}
