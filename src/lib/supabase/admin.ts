import 'server-only';
import { createClient } from '@supabase/supabase-js';

/**
 * service role：繞過 RLS，只給 LINE webhook、LIFF API、排程使用。
 * 呼叫前必須先在伺服器端驗證身分（X-Line-Signature、LIFF ID Token、CRON_SECRET）。
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('缺少 SUPABASE_SERVICE_ROLE_KEY');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
}
