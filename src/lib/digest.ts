import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { push } from './line/client';
import { boundViewers } from './viewer';
import { frequentLateUnits } from './late';
import { settledSince } from './settled';
import { findPending, formatDeferrals, formatFrequentLate, formatPending, formatSettled, type DeferredItem, type PendingBill, type PendingUnit } from './pending';

export function siteUrl() {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? `https://${host}` : 'https://rent-system-vert.vercel.app';
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

const ADMIN_HINT = '（請到「通知」頁查看）'; // 只給管理員看

export interface Digest { text: string; viewerText: string; hasContent: boolean; viewerHasContent: boolean }

/**
 * 管理員摘要（規格 §11：每日 20:00）。since＝統計「新」事項的起點；待處理數量為目前總數。
 * settledFrom＝補繳紀錄的起點（每晚推播時為上一次摘要的時間，才不會漏掉或重複）。
 * text 給管理員；viewerText 給檢視者，不含後台連結（他們沒有後台帳號）與經常遲繳名單（只提醒管理者）。
 */
export async function buildDigest(db: SupabaseClient, since: Date, settledFrom: Date = since): Promise<Digest> {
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
  lines.push(...await settledLines(db, settledFrom), ...await pendingLines(db, today), ...await deferralLines(db, today));
  const adminOnly = await lateLines(db, today);
  const d = new Date(`${today}T00:00:00Z`);
  const title = `【管理摘要】${Number(today.slice(5, 7))}/${Number(today.slice(8, 10))}（${WEEK[d.getUTCDay()]}）`;
  const body = (xs: string[]) => `${title}\n${xs.length ? xs.join('\n') : '今天沒有需要處理的事項。'}`;
  const all = [...lines, ...adminOnly];
  return {
    hasContent: all.length > 0, viewerHasContent: lines.length > 0,
    viewerText: body(lines).replace(ADMIN_HINT, ''), text: all.length ? `${body(all)}\n\n後台：${siteUrl()}` : body(all),
  };
}

type UnitName = { room_no: string; buildings: { name: string }; tenants: { name: string; is_active: boolean }[] };
const place = (u: UnitName) => ({ building: u.buildings.name, room_no: u.room_no, names: u.tenants.filter((t) => t.is_active).map((t) => t.name) });

/** 剛確認收款的補繳（前幾個月的租金），讓檢視者知道報表上的「未繳」已經收到。 */
async function settledLines(db: SupabaseClient, from: Date): Promise<string[]> {
  const xs = await settledSince(db, from.toISOString()).catch((e) => { console.error('settled failed', e); return []; });
  if (!xs.length) return [];
  const { data } = await db.from('units').select('id, room_no, buildings(name), tenants(name, is_active)').in('id', [...new Set(xs.map((x) => x.unitId))]);
  const unit = new Map(((data ?? []) as unknown as (UnitName & { id: string })[]).map((u) => [u.id, u]));
  return formatSettled(xs.filter((x) => unit.has(x.unitId)).map((x) => ({ ...place(unit.get(x.unitId)!), period: x.period, owed: x.amount, paidOn: x.paidOn, hasProof: x.hasProof, settled: x.settled })));
}

/** 上一次成功發出摘要的時間；沒發過就從 24 小時前算起，最多往前 7 天。 */
async function lastDigestAt(db: SupabaseClient, now: Date): Promise<Date> {
  const floor = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const { data } = await db.from('notifications_log').select('sent_at').in('kind', ['admin_digest', 'viewer_digest']).eq('status', 'sent').gte('sent_at', floor);
  const last = ((data ?? []) as { sent_at: string }[]).map((r) => r.sent_at).sort().at(-1);
  return last ? new Date(last) : new Date(now.getTime() - 86_400_000);
}

/** 延後繳名單。資料庫還沒加欄位時查詢會失敗，視為沒有。 */
async function deferralLines(db: SupabaseClient, today: string): Promise<string[]> {
  const { data } = await db.from('bills').select('period, status, total, paid_amount, deferred_until, units(room_no, buildings(name), tenants(name, is_active))')
    .not('deferred_until', 'is', null).in('status', ['draft', 'issued', 'partial']).neq('kind', 'final');
  type B = { period: string; status: string; total: number; paid_amount: number; deferred_until: string; units: UnitName };
  const xs: DeferredItem[] = ((data ?? []) as unknown as B[]).map((b) => ({ ...place(b.units), period: b.period, status: b.status, deferred_until: b.deferred_until, owed: b.total - b.paid_amount }));
  return formatDeferrals(xs, today);
}

/** 經常遲繳：每月 1 日（提早約時間）與 16 日（剛過寬限期）各提醒管理者一次，不每天重複。 */
async function lateLines(db: SupabaseClient, today: string): Promise<string[]> {
  if (![1, 16].includes(Number(today.slice(8, 10)))) return [];
  const late = await frequentLateUnits(db, today).catch((e) => { console.error('late units failed', e); return new Map<string, string[]>(); });
  if (!late.size) return [];
  const { data } = await db.from('units').select('id, room_no, buildings(name), tenants(name, is_active)').in('id', [...late.keys()]);
  return formatFrequentLate(((data ?? []) as unknown as (UnitName & { id: string })[]).map((u) => ({ ...place(u), period: '', count: late.get(u.id)!.length })).filter((x) => x.names.length));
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
    db.from('bills').select('*')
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
  const now = new Date();
  const digest = await buildDigest(db, new Date(now.getTime() - 24 * 3600_000), await lastDigestAt(db, now));
  const [admins, viewers] = await Promise.all([boundAdmins(db), boundViewers(db)]);
  const counts = { admins: admins.length, viewers: viewers.length };
  if (dry || !digest.hasContent) return { sent: 0, ...counts, ...digest };
  const adminLines = new Set(admins.map((a) => a.line_user_id));
  const targets = [
    ...admins.map((a) => ({ id: a.id, to: a.line_user_id, text: digest.text, kind: 'admin_digest' })),
    // 同一個 LINE 已是管理員就不重複發
    ...viewers.filter((v) => digest.viewerHasContent && !adminLines.has(v.line_user_id)).map((v) => ({ id: v.id, to: v.line_user_id, text: digest.viewerText, kind: 'viewer_digest' })),
  ];
  const today = taipeiToday();
  let sent = 0;
  for (const t of targets) {
    const { error: dup } = await db.from('notifications_log')
      .insert({ kind: t.kind, target: t.id, scheduled_for: today, priority: 'P1', status: 'pending' });
    if (dup) continue; // 今天已發過
    const r = await push(t.to, [{ type: 'text', text: t.text }]);
    await db.from('notifications_log').update({ status: r.ok ? 'sent' : 'failed', sent_at: now.toISOString(), error: r.error, attempts: 1 })
      .eq('kind', t.kind).eq('target', t.id).eq('scheduled_for', today);
    if (r.ok) sent++;
  }
  return { sent, ...counts, ...digest };
}

export interface ProofNotice {
  billId: string; place: string; tenant: string; period: string; amount: number; paidOn: string; last5?: string;
  /** 上傳當下還欠的金額；金額還沒算出來（未上傳電表）時為 null。 */
  owed: number | null;
}

export function proofText(p: ProofNotice): string {
  const money = (n: number) => `${n.toLocaleString('zh-TW')} 元`;
  const diff = p.owed === null ? 0 : p.amount - p.owed;
  return [
    `【匯款證明】${p.place} ${p.tenant}`,
    `${Number(p.period.slice(5, 7))} 月租金，匯款 ${money(p.amount)}`,
    ...(diff ? [`⚠ 應繳 ${money(p.owed!)}，${diff < 0 ? '少' : '多'} ${money(Math.abs(diff))}`] : []),
    `匯款日期：${Number(p.paidOn.slice(5, 7))}/${Number(p.paidOn.slice(8, 10))}${p.last5 ? `（後五碼 ${p.last5}）` : ''}`,
    '', `核對：${siteUrl()}/payments`,
  ].join('\n');
}

/**
 * 租客上傳匯款證明：立即推播給所有已綁定的管理員（Carl 2027-01-02 決定；電表仍只列入每晚摘要）。
 * 同一張帳單同一天只通知一次，租客重傳不重複佔額度。失敗只記錄，不影響租客上傳。
 */
export async function notifyPaymentProof(db: SupabaseClient, p: ProofNotice) {
  const today = taipeiToday(), text = proofText(p);
  for (const a of await boundAdmins(db)) {
    try {
      const { error: dup } = await db.from('notifications_log')
        .insert({ kind: 'admin_payment', target: a.id, bill_id: p.billId, scheduled_for: today, priority: 'P1', status: 'pending' });
      if (dup) continue; // 今天已通知過這張帳單
      const r = await push(a.line_user_id, [{ type: 'text', text }]).catch((e) => ({ ok: false, error: String(e) }));
      await db.from('notifications_log').update({ status: r.ok ? 'sent' : 'failed', sent_at: r.ok ? new Date().toISOString() : null, error: r.error?.slice(0, 500) ?? null, attempts: 1 })
        .eq('kind', 'admin_payment').eq('target', a.id).eq('bill_id', p.billId).eq('scheduled_for', today);
    } catch (e) { console.error('payment proof push failed', e); }
  }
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
