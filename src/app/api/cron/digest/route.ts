import { createAdminClient } from '@/lib/supabase/admin';
import { sendDailyDigest } from '@/lib/digest';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** 每日 20:00（台北）管理摘要（管理員與檢視者）。Vercel Cron 12:00 UTC（Hobby 方案會在該小時內觸發）。 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 });
  const r = await sendDailyDigest(createAdminClient());
  return Response.json({ sent: r.sent, admins: r.admins, viewers: r.viewers, hasContent: r.hasContent });
}
