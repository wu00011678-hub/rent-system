import type { Bill, Lease, Priority, Tenant } from './types';
import { dayOfMonth, daysBetween, periodOf } from './dates';
import { addDays } from './late';

export type MessageKind = 'rent_10' | 'rent_15' | 'rent_22' | 'rent_deferred' | 'meter_deferred' | 'lease_45' | 'lease_30' | 'water_1' | 'water_8';

export interface PlannedMessage {
  key: string; kind: MessageKind; priority: Priority;
  tenantId: string; lineUserId: string; unitId: string;
  billId?: string; leaseId?: string; variant?: 'A' | 'B';
}
export interface Skipped { kind: MessageKind; unitId: string; reason: 'no_line_bound' | 'blocked' | 'paused' | 'no_bank_account' }

const RENT_KIND: Record<number, MessageKind> = { 10: 'rent_10', 15: 'rent_15', 22: 'rent_22' };
export const PRIORITY_RANK: Record<Priority, number> = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4 };

/** 收件人：主要聯絡人優先；已綁定且未封鎖者。回傳 reason 供後台「待處理」清單使用。 */
export function pickRecipient(unitId: string, tenants: Tenant[]):
  { tenant: Tenant } | { reason: 'no_line_bound' | 'blocked' } {
  const members = tenants.filter((t) => t.unitId === unitId && t.isActive && t.lineUserId);
  if (members.length === 0) return { reason: 'no_line_bound' };
  const ok = members.filter((t) => t.lineStatus === 'active');
  if (ok.length === 0) return { reason: 'blocked' };
  const primary = ok.find((t) => t.isPrimaryContact) ?? ok[0]!;
  return { tenant: primary };
}

export interface RentPlanInput {
  today: string; bills: Bill[]; tenants: Tenant[]; sentKeys: Set<string>;
  reminderDays?: number[];
  /** 所屬棟別尚未填收款帳戶的房間：不發帳單通知，後台顯示警示（規格 4.10）。 */
  noBankAccountUnitIds?: Set<string>;
}

/**
 * 每月 10 日：所有人（含已繳，文案註明「已繳請忽略」）。
 * 15、22 日：只提醒「尚未繳納」＝ issued／partial（規格 4.4 已確認）；draft、「已回報待核對」與已繳不催。
 * 棟別未設定收款帳戶者不發，列入 skipped。
 * 約好延後繳的帳單，約定日（含當天）前不發；當天改由 planDeferredReminders 提醒。
 * 暫停提醒的帳單一律略過；同一 key 不重複發送（排程可重跑）。
 */
export function planRentReminders(i: RentPlanInput): { messages: PlannedMessage[]; skipped: Skipped[] } {
  const day = dayOfMonth(i.today);
  const kind = (i.reminderDays ?? [10, 15, 22]).includes(day) ? RENT_KIND[day] : undefined;
  const messages: PlannedMessage[] = [], skipped: Skipped[] = [];
  if (!kind) return { messages, skipped };

  const period = periodOf(i.today);
  for (const bill of i.bills.filter((b) => b.period === period)) {
    if (bill.remindersPaused) { skipped.push({ kind, unitId: bill.unitId, reason: 'paused' }); continue; }
    if (bill.deferredUntil && bill.deferredUntil >= i.today && ['draft', 'issued', 'partial'].includes(bill.status)) continue;
    if (kind !== 'rent_10' && !['issued', 'partial'].includes(bill.status)) continue;
    if (i.noBankAccountUnitIds?.has(bill.unitId)) { skipped.push({ kind, unitId: bill.unitId, reason: 'no_bank_account' }); continue; }
    const r = pickRecipient(bill.unitId, i.tenants);
    if ('reason' in r) { skipped.push({ kind, unitId: bill.unitId, reason: r.reason }); continue; }
    const key = `${kind}:${r.tenant.id}:${bill.id}:${i.today}`;
    if (i.sentKeys.has(key)) continue;
    messages.push({
      key, kind, priority: kind === 'rent_10' ? 'P0' : 'P1',
      tenantId: r.tenant.id, lineUserId: r.tenant.lineUserId!, unitId: bill.unitId,
      billId: bill.id, variant: bill.hasElectricity ? 'A' : 'B',
    });
  }
  return { messages, skipped };
}

/**
 * 延後繳：約定日還沒繳就提醒租客一次（不限月份）。排程漏跑時 3 天內補發。
 * remindedBillIds＝這個約定日之後已提醒過的帳單。
 */
export function planDeferredReminders(i: { today: string; bills: Bill[]; tenants: Tenant[]; remindedBillIds: Set<string>; noBankAccountUnitIds?: Set<string> }): { messages: PlannedMessage[]; skipped: Skipped[] } {
  const kind = 'rent_deferred' as const;
  const messages: PlannedMessage[] = [], skipped: Skipped[] = [];
  for (const bill of i.bills) {
    const d = bill.deferredUntil;
    if (!d || d > i.today || d < addDays(i.today, -3) || !['draft', 'issued', 'partial'].includes(bill.status) || i.remindedBillIds.has(bill.id)) continue;
    if (bill.remindersPaused) { skipped.push({ kind, unitId: bill.unitId, reason: 'paused' }); continue; }
    if (i.noBankAccountUnitIds?.has(bill.unitId)) { skipped.push({ kind, unitId: bill.unitId, reason: 'no_bank_account' }); continue; }
    const r = pickRecipient(bill.unitId, i.tenants);
    if ('reason' in r) { skipped.push({ kind, unitId: bill.unitId, reason: r.reason }); continue; }
    messages.push({ key: `${kind}:${r.tenant.id}:${bill.id}:${i.today}`, kind, priority: 'P1', tenantId: r.tenant.id, lineUserId: r.tenant.lineUserId!, unitId: bill.unitId, billId: bill.id });
  }
  return { messages, skipped };
}

/**
 * 延後繳的租客還是要上傳當月電表，金額才算得出來：10、15、22 日還沒上傳就提醒，只提電表、不催繳。
 * 跨月後租客不能補傳，所以只看當月帳單；約定日當天改由 planDeferredReminders 提醒。
 */
export function planDeferredMeterReminders(i: { today: string; bills: Bill[]; tenants: Tenant[]; sentKeys: Set<string>; uploadedUnitIds: Set<string>; reminderDays?: number[] }): { messages: PlannedMessage[]; skipped: Skipped[] } {
  const kind = 'meter_deferred' as const;
  const messages: PlannedMessage[] = [], skipped: Skipped[] = [];
  if (!(i.reminderDays ?? [10, 15, 22]).includes(dayOfMonth(i.today))) return { messages, skipped };
  for (const bill of i.bills) {
    if (!bill.deferredUntil || bill.deferredUntil <= i.today || bill.period !== periodOf(i.today)) continue;
    if (bill.status !== 'draft' || bill.hasElectricity || bill.remindersPaused || i.uploadedUnitIds.has(bill.unitId)) continue;
    const r = pickRecipient(bill.unitId, i.tenants);
    if ('reason' in r) { skipped.push({ kind, unitId: bill.unitId, reason: r.reason }); continue; }
    const key = `${kind}:${r.tenant.id}:${bill.id}:${i.today}`;
    if (i.sentKeys.has(key)) continue;
    messages.push({ key, kind, priority: 'P1', tenantId: r.tenant.id, lineUserId: r.tenant.lineUserId!, unitId: bill.unitId, billId: bill.id });
  }
  return { messages, skipped };
}

export interface LeasePlanInput {
  today: string; leases: Lease[]; tenants: Tenant[]; sentKeys: Set<string>;
  alertDays?: [number, number];
}

/**
 * 到期前 45 天、30 天各一次（每份合約每種各一次）。
 * 容錯：排程漏跑時，仍在區間內就補發。
 * 45 天時確認不續租 → 不發 30 天；選擇續約者 30 天仍發（確定日期、辦理簽約）。
 */
export function planLeaseReminders(i: LeasePlanInput): { messages: PlannedMessage[]; skipped: Skipped[] } {
  const [d1, d2] = i.alertDays ?? [45, 30];
  const messages: PlannedMessage[] = [], skipped: Skipped[] = [];
  for (const lease of i.leases) {
    if ((lease.status ?? 'active') !== 'active') continue; // 已結束或提前終止的合約不提醒
    const left = daysBetween(i.today, lease.endDate);
    let kind: MessageKind | null = null;
    if (left <= d1 && left > d2) kind = 'lease_45';
    else if (left <= d2 && left > 0) kind = 'lease_30';
    if (!kind) continue;
    if (kind === 'lease_30' && lease.renewalStatus === 'not_renewing') continue;
    const r = pickRecipient(lease.unitId, i.tenants);
    if ('reason' in r) { skipped.push({ kind, unitId: lease.unitId, reason: r.reason }); continue; }
    const key = `${kind}:${r.tenant.id}:${lease.id}`;
    if (i.sentKeys.has(key)) continue;
    messages.push({
      key, kind, priority: 'P2', tenantId: r.tenant.id, lineUserId: r.tenant.lineUserId!,
      unitId: lease.unitId, leaseId: lease.id,
    });
  }
  return { messages, skipped };
}

export interface WaterPlanInput {
  today: string; shopUnitIds: string[]; uploadedUnitIds: Set<string>;
  tenants: Tenant[]; sentKeys: Set<string>; months?: number[];
}

/**
 * 店面水表（規格 4.11）：6、12 月的 1 日提醒全部店面；8 日只提醒尚未上傳者。
 * 8 日後仍未上傳者由後台待辦清單處理，不再推播。
 */
export function planWaterReminders(i: WaterPlanInput): { messages: PlannedMessage[]; skipped: Skipped[] } {
  const messages: PlannedMessage[] = [], skipped: Skipped[] = [];
  const day = dayOfMonth(i.today), month = Number(i.today.slice(5, 7));
  if (!(i.months ?? [6, 12]).includes(month)) return { messages, skipped };
  const kind: MessageKind | null = day === 1 ? 'water_1' : day === 8 ? 'water_8' : null;
  if (!kind) return { messages, skipped };
  for (const unitId of i.shopUnitIds) {
    if (kind === 'water_8' && i.uploadedUnitIds.has(unitId)) continue;
    const r = pickRecipient(unitId, i.tenants);
    if ('reason' in r) { skipped.push({ kind, unitId, reason: r.reason }); continue; }
    const key = `${kind}:${r.tenant.id}:${unitId}:${i.today}`;
    if (i.sentKeys.has(key)) continue;
    messages.push({ key, kind, priority: 'P3', tenantId: r.tenant.id, lineUserId: r.tenant.lineUserId!, unitId });
  }
  return { messages, skipped };
}

export interface MergedMessage {
  tenantId: string; lineUserId: string; kinds: MessageKind[]; keys: string[]; priority: Priority;
}

/** 同一位租客同一天的多項通知合併成一則；優先級取最高者。 */
export function mergeByTenant(messages: PlannedMessage[]): MergedMessage[] {
  const map = new Map<string, MergedMessage>();
  for (const m of messages) {
    const cur = map.get(m.tenantId);
    if (!cur) { map.set(m.tenantId, { tenantId: m.tenantId, lineUserId: m.lineUserId, kinds: [m.kind], keys: [m.key], priority: m.priority }); continue; }
    cur.kinds.push(m.kind); cur.keys.push(m.key);
    if (PRIORITY_RANK[m.priority] < PRIORITY_RANK[cur.priority]) cur.priority = m.priority;
  }
  return [...map.values()];
}
