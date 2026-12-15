import { createAdminClient } from '@/lib/supabase/admin';
import { BUCKET } from '@/lib/renewal';

/**
 * 已簽署續約書 PDF 下載。連結含 32 字元隨機碼（猜不到），只傳給該房租客與管理員，
 * 讓租客不必登入也能隨時下載留存。
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return new Response('連結不正確', { status: 404 });
  const db = createAdminClient();
  const { data: r } = await db.from('lease_renewals').select('id, pdf_path, start_date, status').eq('access_token', token).maybeSingle();
  if (!r || r.status !== 'signed' || !r.pdf_path) return new Response('找不到這份文件', { status: 404 });
  const { data, error } = await db.storage.from(BUCKET).download(r.pdf_path);
  if (error || !data) return new Response('文件讀取失敗，請稍後再試', { status: 500 });
  const name = encodeURIComponent(`續約書_${r.start_date}.pdf`);
  return new Response(data, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="renewal.pdf"; filename*=UTF-8''${name}`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
