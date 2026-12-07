import { createClient } from '@/lib/supabase/server';
import { runDaily } from '@/lib/daily';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Vercel Cron 進入點（Authorization: Bearer CRON_SECRET）。預覽請用後台「通知預覽」頁。 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 });
  return Response.json(await runDaily(false));
}
