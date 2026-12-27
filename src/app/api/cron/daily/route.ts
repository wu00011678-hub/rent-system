import { createClient } from '@/lib/supabase/server';
import { runDaily } from '@/lib/daily';
import { sendTaskReminders } from '@/lib/admin-tasks';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Vercel Cron 進入點（Authorization: Bearer CRON_SECRET）。預覽請用後台「通知預覽」頁。 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 });
  // 先發管理員自己的提醒事項；出錯不影響租客的帳單與提醒
  const tasks = await sendTaskReminders(createAdminClient()).catch((e) => { console.error('task reminders failed', e); return { error: String(e) }; });
  return Response.json({ ...await runDaily(false), tasks });
}
