import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/** 寫入審計紀錄（金額、狀態、設定的所有變更）。以 service role 寫入，管理員只能讀。 */
export async function audit(db: SupabaseClient, actor: string, action: string, target: string, before: unknown, after: unknown) {
  const { error } = await db.from('audit_log').insert({ actor, action, target, before, after });
  if (error) throw new Error(`審計紀錄寫入失敗：${error.message}`);
}
