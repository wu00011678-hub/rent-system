'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { push } from '@/lib/line/client';
import { taipeiToday } from '@/core/dates';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const LABEL: Record<string, string> = { in_progress: '處理中', done: '已完成' };

/** 報修狀態變更：改為「處理中」「已完成」時各通知租客一次（規格 4.6，P3）。 */
export async function updateRepair(form: FormData) {
  const me = await requireAdmin();
  const id = String(form.get('repair_id') ?? '');
  const status = String(form.get('status') ?? '');
  const note = String(form.get('admin_note') ?? '').trim().slice(0, 500) || null;
  if (!['new', 'in_progress', 'done'].includes(status)) redirect('/repairs');
  const db = await createClient();
  const { data: r } = await db.from('repairs').select('id, unit_id, status, category, units(room_no, buildings(name))').eq('id', id).single();
  if (!r) redirect('/repairs');
  const patch: Record<string, unknown> = { status, admin_note: note, closed_at: status === 'done' ? new Date().toISOString() : null };
  const { error } = await db.from('repairs').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
  await audit(createAdminClient(), me.id, 'repair.update', id, { status: r.status }, patch);

  let notified = '';
  if (status !== r.status && LABEL[status]) {
    const admin = createAdminClient();
    const { data: t } = await admin.from('tenants').select('id, line_user_id, line_status').eq('unit_id', r.unit_id).eq('is_active', true)
      .not('line_user_id', 'is', null).eq('line_status', 'active').order('is_primary_contact', { ascending: false }).limit(1).maybeSingle();
    if (t?.line_user_id) {
      const u = r.units as unknown as { room_no: string; buildings: { name: string } };
      const text = `【${u.buildings.name} ${u.room_no}】您的報修（${r.category}）目前狀態：${LABEL[status]}${note ? `\n管理員說明：${note}` : ''}`;
      const res = await push(t.line_user_id, [{ type: 'text', text }]);
      await admin.from('notifications_log').upsert({ kind: `repair_${status}`, target: t.id, scheduled_for: taipeiToday(), priority: 'P3',
        status: res.ok ? 'sent' : 'failed', sent_at: res.ok ? new Date().toISOString() : null, error: res.ok ? null : res.error?.slice(0, 500) },
        { onConflict: 'kind,target,bill_id,lease_id,scheduled_for', ignoreDuplicates: true });
      notified = res.ok ? '，已通知租客' : '，通知租客失敗';
    } else notified = '（租客未綁定 LINE，未通知）';
  }
  revalidatePath('/repairs');
  redirect(`/repairs?ok=${encodeURIComponent(`已更新${notified}`)}`);
}
