import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { push } from './line/client';
import { boundViewers } from './viewer';
import { findPending, formatPending, type PendingBill, type PendingUnit } from './pending';

export function siteUrl() {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? `https://${host}` : 'https://rent-system-vert.vercel.app';
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

const ADMIN_HINT = '（請到「通知」頁查看）'; // 只給管理員看

export interface Digest { text: string; viewerText: string; hasContent: boolean }

/**
 * 管理員摘要（規格 §11：每日 20:00）。since＝統計「新」事項的起點；待處理數量為目前總數。
 * text 給管理員；viewerText 給檢視者，內容相同但不含後台連結（他們沒有後台帳號）。
 */
export async function buildDigest(db: SupabaseClient, since: Date): Promise<Digest> {
  const s = since.toISOString();
  const head = { count: 'exact' as const, head: true };
  const [newRepairs, urgentRepairs, openRepairs, submitted, uploads, abnormal, failed, bound, renewals] = await Promise.all([
    db.from('repairs').select('id', head).gte('created_at', s),
    db.from('repairs').select('id', head).gte('created_at', s).eq('urgent', true),
    db.from('repairs').select('id', head).eq('status', 'new'),
    db.from('bills').select('id', head).eq('status', 'submitted'),
    db.from('meter_readings').select('id', head).not('submitted_by', 'is', null).gte('submitted_at', s),
    db.from('meter_readings').select('id', head).not('submitted_by', 'is', null).gte('submitted_at', s).eq('flag', 'abnormal'),
    db.from('notifications_log').select('id', head).eq('status', 'failed').gte('scheduled_for', s.slice(0, 10)),
    db.from('audit_log').select('id', head).eq('action', 'tenant.line_bound').gte('at', s),
    db.from('audit_log').select('id', head).eq('action', 'lease.renewal_reply').gte('at', s),
  ]);
  const n = (r: { count: number | null }) => r.count ?? 0;
  const lines: string[] = [];
  if (n(newRepairs) || n(openRepairs)) lines.push(`・新報修 ${n(newRepairs)} 件${n(urgentRepairs) ? `（緊急 ${n(urgentRepairs)}）` : ''}｜尚未處理共 ${n(openRepairs)} 件`);
  if (n(submitted)) lines.push(`・待確認匯款 ${n(submitted)} 筆`);
  if (n(uploads)) lines.push(`・新上傳電表 ${n(uploads)} 間${n(abnormal) ? `（用電異常 ${n(abnormal)}）` : ''}`);
  if (n(failed)) lines.push(`・推播失敗 ${n(failed)} 則${ADMIN_HINT}`);
  if (n(bound)) lines.push(`・新綁定 LINE ${n(bound)} 位`);
  if (n(renewals)) lines.push(`・續約回覆 ${n(renewals)} 則`);
  const today = taipeiToday();
  lines.push(...await pendingLines(db, today));
  const d = new Date(`${today}T00:00:00Z`);
  const title = `【管理摘要】${Number(today.slice(5, 7))}/${Number(today.slice(8, 10))}（${WEEK[d.getUTCDay()]}）`;
  const body = `${title}\n${lines.length ? lines.join('\n') : '今天沒有需要處理的事項。'}`;
  const viewerText = body.replace(ADMIN_HINT, '');
  return { hasContent: lines.length > 0, viewerText, text: lines.length ? `${body}\n\n後台：${siteUrl()}` : body };
}

/** 已綁定 LINE 的房間中，還沒上傳電表／還沒匯款的名單（見 pending.ts）。 */
async function pendingLines(db: SupabaseClient, today: string): Promise<string[]> {
  const { data: ts } = await db.from('tenants').select('name, unit_id, units(id, room_no, type, buildings(name))')
    .eq('is_active', true).not('line_user_id', 'is', null);
  type T = { name: string; unit_id: string; units: { id: string; room_no: string; type: string; buildings: { name: string } } };
  const units = new Map<string, PendingUnit>();
  for (const t of (ts ?? []) as unknown as T[]) {
    const u = units.get(t.unit_id) ?? { id: t.unit_id, building: t.units.buildings.name, room_no: t.units.room_no, type: t.units.type, names: [] };
    u.names.push(t.name);
    units.set(t.unit_id, u);
  }
  if (!units.size) return [];
  const ids = [...units.keys()];
  const period = today.slice(0, 7);
  const [bills, reads] = await Promise.all([
    db.from('bills').select('unit_id, period, status, kind, total, paid_amount, reminders_paused')
      .in('unit_id', ids).in('status', ['draft', 'issued', 'partial']).lte('period', period),
    db.from('meter_readings').select('unit_id').in('unit_id', ids).eq('period', period).eq('meter_type', 'electric'),
  ]);
  const p = findPending({ today, units: [...units.values()], bills: (bills.data ?? []) as PendingBill[], readUnitIds: new Set((reads.data ?? []).map((r) => r.unit_id as string)) });
  return formatPending(p, today);
}

export async function boundAdmins(db: SupabaseClient) {
  const { data } = await db.from('admins').select('id, line_user_id').not('line_user_id', 'is', null);
  return (data ?? []) as { id: string; line_user_id: string }[];
}

/** 每日摘要推播：沒有事項就不發（省推播額度）；同一天同一位收件人只發一次。管理員與檢視者都會收到。 */
export async function sendDailyDigest(db: SupabaseClient, dry = false) {
  const digest = await buildDigest(db, new Date(Date.now() - 24 * 3600_000));
  const [admins, viewers] = await Promise.all([boundAdmins(db), boundViewers(db)]);
  const counts = { admins: admins.length, viewers: viewers.length };
  if (dry || !digest.hasContent) return { sent: 0, ...counts, ...digest };
  const adminLines = new Set(admins.map((a) => a.line_user_id));
  const targets = [
    ...admins.map((a) => ({ id: a.id, to: a.line_user_id, text: digest.text, kind: 'admin_digest' })),
    // 同一個 LINE 已是管理員就不重複發
    ...viewers.filter((v) => !adminLines.has(v.line_user_id)).map((v) => ({ id: v.id, to: v.line_user_id, text: digest.viewerText, kind: 'viewer_digest' })),
  ];
  const today = taipeiToday();
  let sent = 0;
  for (const t of targets) {
    const { error: dup } = await db.from('notifications_log')
      .insert({ kind: t.kind, target: t.id, scheduled_for: today, priority: 'P1', status: 'pending' });
    if (dup) continue; // 今天已發過
    const r = await push(t.to, [{ type: 'text', text: t.text }]);
    await db.from('notifications_log').update({ status: r.ok ? 'sent' : 'failed', sent_at: new Date().toISOString(), error: r.error, attempts: 1 })
      .eq('kind', t.kind).eq('target', t.id).eq('scheduled_for', today);
    if (r.ok) sent++;
  }
  return { sent, ...counts, ...digest };
}

/** 緊急報修：立即推播給所有已綁定的管理員。失敗只記錄，不影響租客送出。 */
export async function notifyUrgentRepair(db: SupabaseClient, info: { place: string; tenant: string; category: string; description: string }) {
  const admins = await boundAdmins(db);
  const text = `【緊急報修】${info.place} ${info.tenant}\n類別：${info.category}\n${info.description || '（未填描述）'}\n\n處理：${siteUrl()}/repairs`;
  for (const a of admins) {
    try {
      const r = await push(a.line_user_id, [{ type: 'text', text }]);
      if (!r.ok) console.error('urgent repair push failed', r.status, r.error);
    } catch (e) { console.error('urgent repair push failed', e); }
  }
}
