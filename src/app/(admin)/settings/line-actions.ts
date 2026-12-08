'use server';
import { randomInt } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { sendDailyDigest } from '@/lib/digest';
import { createAdminClient } from '@/lib/supabase/admin';

/** 產生 6 碼管理員綁定碼（15 分鐘有效），在官方帳號聊天室傳「管理員綁定 123456」。 */
export async function createAdminBindCode() {
  const me = await requireAdmin();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const { error } = await createAdminClient().from('admins')
    .update({ line_bind_code: code, line_bind_expires: new Date(Date.now() + 15 * 60_000).toISOString() }).eq('id', me.id);
  if (error) redirect(`/settings?err=${encodeURIComponent('資料庫尚未更新（缺少管理員 LINE 欄位），請聯絡技術人員')}`);
  revalidatePath('/settings');
  redirect('/settings#line');
}

export async function unbindAdminLine() {
  const me = await requireAdmin();
  const db = createAdminClient();
  await db.from('admins').update({ line_user_id: null, line_bind_code: null, line_bind_expires: null }).eq('id', me.id);
  await audit(db, me.id, 'admin.line_unbound', me.id, null, null);
  revalidatePath('/settings');
  redirect('/settings?ok=unbound#line');
}

/** 立即發送一次摘要（測試用；會用掉推播額度，且當天 20:00 不再重發）。 */
export async function sendDigestNow() {
  await requireAdmin();
  const r = await sendDailyDigest(createAdminClient());
  redirect(`/settings?ok=${r.sent ? 'digest' : r.hasContent ? 'digest_dup' : 'digest_empty'}#line`);
}
