import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 記錄合約是哪幾位租客的（租客合約歷史用）。
 * 尚未執行 10_lease_tenants.sql 時資料表不存在：只記錄錯誤，不影響入住、續約等主要流程。
 */
export async function linkLeaseTenants(db: SupabaseClient, leaseIds: string[], tenantIds: string[]) {
  const rows = leaseIds.flatMap((lease_id) => tenantIds.map((tenant_id) => ({ lease_id, tenant_id })));
  if (!rows.length) return;
  const { error } = await db.from('lease_tenants').upsert(rows, { onConflict: 'lease_id,tenant_id', ignoreDuplicates: true });
  if (error) console.error('lease_tenants link failed', error.message);
}
