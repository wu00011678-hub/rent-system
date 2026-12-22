'use server';
import { randomInt } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin, requireOwner } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { sendDailyDigest } from '@/lib/digest';
import { createAdminClient } from '@/lib/supabase/admin';
import { VIEWER_CODE_HOURS } from '@/lib/viewer';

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

const newViewerCode = () => ({
  bind_code: String(randomInt(0, 1_000_000)).padStart(6, '0'),
  bind_expires: new Date(Date.now() + VIEWER_CODE_HOURS * 3600_000).toISOString(),
});
const viewerError = (msg: string): never => redirect(`/settings?err=${encodeURIComponent(msg)}#viewers`);

/** 新增檢視者並產生綁定碼；對方在官方帳號聊天室傳「摘要綁定 123456」。 */
export async function addViewer(form: FormData) {
  const me = await requireOwner();
  const name = String(form.get('name') ?? '').trim().slice(0, 30);
  if (!name) viewerError('請填檢視者的稱呼');
  const db = createAdminClient();
  const { data, error } = await db.from('digest_viewers').insert({ name, ...newViewerCode() }).select('id').single();
  if (error || !data) return viewerError('新增失敗，請再試一次；若一直失敗，可能是資料庫尚未更新（11_digest_viewers.sql）');
  await audit(db, me.id, 'viewer.added', data.id, null, { name });
  revalidatePath('/settings');
  redirect('/settings#viewers');
}

/** 綁定碼過期時重新產生（只限尚未綁定的檢視者）。 */
export async function renewViewerCode(form: FormData) {
  await requireOwner();
  const { error } = await createAdminClient().from('digest_viewers').update(newViewerCode()).eq('id', String(form.get('id'))).is('line_user_id', null);
  if (error) viewerError('產生綁定碼失敗，請再試一次');
  revalidatePath('/settings');
  redirect('/settings#viewers');
}

/** 移除檢視者：立即停止發送，對方傳「摘要」也不再有回應。 */
export async function removeViewer(form: FormData) {
  const me = await requireOwner();
  const db = createAdminClient();
  const { data, error } = await db.from('digest_viewers').delete().eq('id', String(form.get('id'))).select('id, name').maybeSingle();
  if (error) viewerError('移除失敗，請再試一次');
  if (data) await audit(db, me.id, 'viewer.removed', data.id, { name: data.name }, null);
  revalidatePath('/settings');
  redirect('/settings?ok=viewer_removed#viewers');
}
