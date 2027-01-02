import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { push } from '@/lib/line/client';
import { composeMessage, leaseQuickReply } from '@/lib/notify-text';
import { mergeByTenant, planDeferredMeterReminders, planDeferredReminders, planLeaseReminders, planRentReminders, planWaterReminders, type PlannedMessage } from '@/core/reminders';
import { gateByQuota } from '@/core/quota';
import { taipeiToday } from '@/core/dates';
import { addDays } from '@/core/late';
import { prevPeriodOf } from '@/lib/meter';
import type { Bill, Lease, Tenant } from '@/core/types';
import { cotenantFeeDue } from '@/core/cotenant';
import { activateUpcomingLeases } from '@/lib/renewal';
import { BANK_COLS, bankForRoom, type FloorBankAccount } from '@/lib/bank';


export type DailyResult = Awaited<ReturnType<typeof runDaily>>;

/**
 * 每日排程本體（台灣 10:00）：
 * 1. 確保當月帳單存在（每月 1 日建立 draft；漏跑會補建）
 * 2. 10／15／22 日繳費提醒、合約 45／30 天、店面水表 6／12 月提醒
 * 3. 同租客合併一則、依額度與優先級控管、寫通知紀錄（冪等，可重跑）
 * dry=true 只預覽：不建帳單、不發送、不寫紀錄。
 */
export async function runDaily(dry: boolean) {
  const db = createAdminClient();
  const today = taipeiToday(), period = today.slice(0, 7);
  const must = <T,>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
    if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data as T;
  };

  // ── 設定 ──
  const settings = new Map((must(await db.from('settings').select('key, value'), 'settings') as { key: string; value: unknown }[]).map((s) => [s.key, s.value]));
  const reminderDays = (settings.get('reminder_days') as number[]) ?? [10, 15, 22];
  const leaseDays = (settings.get('lease_alert_days') as [number, number]) ?? [45, 30];
  const waterMonths = (settings.get('water_reading_months') as number[]) ?? [6, 12];
  const cap = Number(settings.get('line_push_monthly_cap') ?? 200), lowCap = Number(settings.get('low_priority_cap') ?? 100);

  // ── 0. 線上續約：開始日已到的新合約轉為生效 ──
  const leasesActivated = await activateUpcomingLeases(db, today, dry);
  const { data: upcoming } = await db.from('leases').select('unit_id').eq('status', 'upcoming');
  const renewedUnits = new Set((upcoming ?? []).map((l) => l.unit_id)); // 已簽好續約：不再發到期提醒

  // ── 資料 ──
  const units = must(await db.from('units').select(`*, buildings(name, ${BANK_COLS})`), 'units') as unknown as
    { id: string; building_id: string; room_no: string; type: 'room' | 'shop'; base_rent: number; cotenant_fee?: number; status: string; buildings: { name: string; bank_name: string | null; bank_code: string | null; bank_account: string | null; bank_account_holder: string | null; floor_bank_accounts?: FloorBankAccount[] | null } }[];
  const bankOf = new Map(units.map((u) => [u.id, bankForRoom(u.buildings, u.room_no)]));
  const tRows = must(await db.from('tenants').select('id, unit_id, name, phone_last4, line_user_id, line_status, is_primary_contact, is_active').eq('is_active', true), 'tenants') as
    { id: string; unit_id: string; name: string; phone_last4: string | null; line_user_id: string | null; line_status: 'active' | 'blocked'; is_primary_contact: boolean; is_active: boolean }[];
  const lRows = must(await db.from('leases').select('id, unit_id, end_date, rent, renewal_status, status').eq('status', 'active'), 'leases') as
    { id: string; unit_id: string; end_date: string | null; rent: number; renewal_status: Lease['renewalStatus']; status: 'active' }[];

  // ── 1. 當月帳單（draft）：有在租租客的房間 ──
  const occupied = new Set(tRows.map((t) => t.unit_id));
  const prevBills = must(await db.from('bills').select('*').eq('period', prevPeriodOf(period)).neq('kind', 'final'), 'prev bills') as { unit_id: string; total: number; paid_amount: number; status: string; deferred_until?: string | null }[];
  const prevByUnit = new Map(prevBills.map((b) => [b.unit_id, b]));
  // 已有本月帳單（含入住首期）、或入住首期在之後月份（還沒入住）的房間不建
  const { data: openBills } = await db.from('bills').select('unit_id, period, kind').gte('period', period).neq('kind', 'final');
  const skipUnits = new Set((openBills ?? []).filter((b) => b.period === period || b.kind === 'move_in').map((b) => b.unit_id));
  const newBills = units.filter((u) => occupied.has(u.id) && !skipUnits.has(u.id)).map((u) => {
    const lease = lRows.find((l) => l.unit_id === u.id);
    const prev = prevByUnit.get(u.id);
    // 前期結轉：上月已核對（paid／partial）才自動帶入差額；其他情況由管理員手動調整。
    // 約好延後繳的短繳留在原月份分開收，不併入本月，避免同一筆錢算兩次。
    const carry = prev && (prev.status === 'paid' || (prev.status === 'partial' && !prev.deferred_until)) ? prev.total - prev.paid_amount : 0;
    const rent = (lease?.rent ?? u.base_rent) + cotenantFeeDue(u.cotenant_fee, tRows.filter((t) => t.unit_id === u.id).length);
    return { unit_id: u.id, period, rent, carry_over: carry, total: rent + carry, status: 'draft', due_date: `${period}-${String(settings.get('due_day') ?? 10).padStart(2, '0')}` };
  });
  let billsCreated = 0;
  if (!dry && newBills.length) {
    const r = await db.from('bills').upsert(newBills, { onConflict: 'unit_id,period,kind', ignoreDuplicates: true }).select('id');
    if (r.error) throw new Error(`create bills: ${r.error.message}`);
    billsCreated = r.data?.length ?? 0;
  }

  const bRows = must(await db.from('bills').select('*').eq('period', period).neq('kind', 'final'), 'bills') as
    { id: string; unit_id: string; period: string; rent: number; electricity: number; carry_over: number; adjustment: number; water_fee: number; total: number; status: Bill['status']; reminders_paused: boolean; deposit: number; prorate_note: string | null; deferred_until?: string | null }[];
  const unitById = new Map(units.map((u) => [u.id, u]));

  // ── 2. 規劃提醒 ──
  const tenants: Tenant[] = tRows.map((t) => ({ id: t.id, unitId: t.unit_id, name: t.name, phoneLast4: t.phone_last4, lineUserId: t.line_user_id, lineStatus: t.line_status, isPrimaryContact: t.is_primary_contact, isActive: t.is_active }));
  const toBill = (b: (typeof bRows)[number]): Bill => ({ id: b.id, unitId: b.unit_id, period: b.period, total: b.total, status: b.status, hasElectricity: b.status !== 'draft' || unitById.get(b.unit_id)?.type === 'shop', remindersPaused: b.reminders_paused, deferredUntil: b.deferred_until });
  const bills = bRows.map(toBill);
  const leases: Lease[] = lRows.filter((l) => l.end_date && !renewedUnits.has(l.unit_id)).map((l) => ({ id: l.id, unitId: l.unit_id, endDate: l.end_date!, renewalStatus: l.renewal_status, status: l.status }));
  const noBank = new Set(units.filter((u) => !bankOf.get(u.id)!.bank_account).map((u) => u.id));
  const shopIds = units.filter((u) => u.type === 'shop' && occupied.has(u.id)).map((u) => u.id);
  const { data: meterUp } = await db.from('meter_readings').select('unit_id').eq('meter_type', 'electric').eq('period', period);
  const meterDone = new Set((meterUp ?? []).map((m) => m.unit_id as string));
  const { data: waterUp } = await db.from('meter_readings').select('unit_id').eq('meter_type', 'water').eq('period', period);

  // 已處理過的 key（冪等）：當天的帳單／水表提醒、所有合約提醒
  const { data: logRows } = await db.from('notifications_log').select('kind, target, bill_id, lease_id, scheduled_for').or(`scheduled_for.eq.${today},kind.in.(lease_45,lease_30)`);
  const tenantUnit = new Map(tRows.map((t) => [t.id, t.unit_id]));
  const sentKeys = new Set((logRows ?? []).map((r) =>
    r.kind.startsWith('lease') ? `${r.kind}:${r.target}:${r.lease_id}` :
    r.kind.startsWith('water') ? `${r.kind}:${r.target}:${tenantUnit.get(r.target)}:${r.scheduled_for}` :
    `${r.kind}:${r.target}:${r.bill_id}:${r.scheduled_for}`));

  const rent = planRentReminders({ today, bills, tenants, sentKeys, reminderDays, noBankAccountUnitIds: noBank });
  // 延後繳：約定日到了還沒繳（含前幾個月的帳單）。欄位還沒建立時查詢會失敗，視為沒有。
  const { data: dRows } = await db.from('bills').select('*').neq('kind', 'final').in('status', ['draft', 'issued', 'partial'])
    .gte('deferred_until', addDays(today, -3)).lte('deferred_until', today);
  const dueRows = (dRows ?? []) as (typeof bRows[number] & { paid_amount: number; deferred_until: string })[];
  const { data: dLogs } = dueRows.length
    ? await db.from('notifications_log').select('bill_id, scheduled_for').eq('kind', 'rent_deferred').in('bill_id', dueRows.map((b) => b.id))
    : { data: [] };
  const reminded = new Set(dueRows.filter((b) => (dLogs ?? []).some((l) => l.bill_id === b.id && l.scheduled_for >= b.deferred_until)).map((b) => b.id));
  const deferral = planDeferredReminders({ today, bills: dueRows.map(toBill), tenants, remindedBillIds: reminded, noBankAccountUnitIds: noBank });
  const lease = planLeaseReminders({ today, leases, tenants, sentKeys, alertDays: leaseDays });
  const meter = planDeferredMeterReminders({ today, bills, tenants, sentKeys, uploadedUnitIds: meterDone, reminderDays });
  const water = planWaterReminders({ today, shopUnitIds: shopIds, uploadedUnitIds: new Set((waterUp ?? []).map((w) => w.unit_id)), tenants, sentKeys, months: waterMonths });
  const planned: PlannedMessage[] = [...rent.messages, ...deferral.messages, ...meter.messages, ...lease.messages, ...water.messages];
  const merged = mergeByTenant(planned);

  // ── 3. 額度：以 LINE 回報的本月用量為準 ──
  let used = 0;
  try {
    const q = await fetch('https://api.line.me/v2/bot/message/quota/consumption', { headers: { Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}` }, signal: AbortSignal.timeout(8000) });
    if (q.ok) used = ((await q.json()) as { totalUsage: number }).totalUsage;
  } catch { /* 查不到用量時以 0 計，仍受 lowCap 與 cap 控管 */ }
  const { count: lowUsed } = await db.from('notifications_log').select('id', { count: 'exact', head: true })
    .in('priority', ['P2', 'P3', 'P4']).eq('status', 'sent').gte('scheduled_for', `${period}-01`);
  const gated = gateByQuota(merged, { used, lowUsed: lowUsed ?? 0, cap, lowCap });

  const byKey = new Map(planned.map((m) => [m.key, m]));
  const logFor = (key: string, priority: string, status: string) => {
    const m = byKey.get(key)!;
    return { kind: m.kind, target: m.tenantId, bill_id: m.billId ?? null, lease_id: m.leaseId ?? null, scheduled_for: today, priority, status };
  };
  const monthLabel = `${Number(period.slice(5))} 月`;
  const result = { today, dry, billsCreated, leasesActivated, planned: planned.length, merged: merged.length, sent: 0, failed: 0, deferred: gated.deferred.length,
    skipped: [...rent.skipped, ...deferral.skipped, ...meter.skipped, ...lease.skipped, ...water.skipped], used, warn70: gated.warn70 };
  const buildMessage = (m: (typeof merged)[number]) => {
    const first = byKey.get(m.keys[0]!)!;
    const u = unitById.get(first.unitId)!;
    const bill = bRows.find((b) => b.unit_id === u.id);
    const leaseMsg = planned.find((p) => m.keys.includes(p.key) && p.kind === 'lease_45');
    const leaseRow = lRows.find((l) => l.unit_id === u.id);
    const dueBills = dueRows.filter((b) => m.keys.some((k) => byKey.get(k)?.kind === 'rent_deferred' && byKey.get(k)?.billId === b.id))
      .map((b) => ({ monthLabel: `${Number(b.period.slice(5))} 月`, owed: b.total - b.paid_amount, hasReading: b.status !== 'draft' || u.type === 'shop', canUpload: b.period === period && !meterDone.has(b.unit_id) }));
    const text = composeMessage(m.kinds, {
      dueBills,
      label: `${u.buildings.name} ${u.room_no}`, monthLabel, bank: bankOf.get(u.id)!, leaseEnd: leaseRow?.end_date ?? null,
      bill: bill ? { ...bill, hasReading: bill.status !== 'draft' || u.type === 'shop' } : null,
    });
    const msg: Record<string, unknown> = { type: 'text', text };
    if (leaseMsg?.leaseId) msg.quickReply = leaseQuickReply(leaseMsg.leaseId);
    return { room: `${u.buildings.name} ${u.room_no}`, text, msg };
  };
  const show = (m: (typeof merged)[number]) => { const { room, text } = buildMessage(m); return { room, text, kinds: m.kinds, priority: m.priority }; };
  const preview = dry ? gated.send.map(show) : [];
  const deferredPreview = gated.deferred.map(show);
  const skippedRooms = result.skipped.map((x) => ({ ...x, room: `${unitById.get(x.unitId)?.buildings.name ?? ''} ${unitById.get(x.unitId)?.room_no ?? ''}` }));
  if (dry) return { ...result, billsToCreate: newBills.length, preview, deferredPreview, skippedRooms };

  // 待人工發送：記為 deferred（後台列出）
  if (gated.deferred.length) await db.from('notifications_log').upsert(gated.deferred.flatMap((m) => m.keys.map((k) => logFor(k, m.priority, 'deferred'))), { onConflict: 'kind,target,bill_id,lease_id,scheduled_for', ignoreDuplicates: true });

  for (const m of gated.send) {
    // 先寫入 pending 佔位；若已存在（重跑或重複觸發）就不再發
    const claim = await db.from('notifications_log').upsert(m.keys.map((k) => logFor(k, m.priority, 'pending')), { onConflict: 'kind,target,bill_id,lease_id,scheduled_for', ignoreDuplicates: true }).select('id');
    if (claim.error || (claim.data?.length ?? 0) < m.keys.length) { if (claim.data?.length) await db.from('notifications_log').delete().in('id', claim.data.map((c) => c.id)); continue; }
    const { msg } = buildMessage(m);
    const r = await push(m.lineUserId, [msg]);
    const ids = claim.data!.map((c) => c.id);
    await db.from('notifications_log').update(r.ok ? { status: 'sent', sent_at: new Date().toISOString(), attempts: 1 } : { status: 'failed', error: `${r.status} ${r.error ?? ''}`.slice(0, 500), attempts: 3 }).in('id', ids);
    if (r.ok) result.sent++; else result.failed++;
  }

  await db.from('audit_log').insert({ actor: null, action: 'cron.daily', target: today, after: { ...result, skipped: result.skipped.length } });
  return { ...result, billsToCreate: 0, preview, deferredPreview, skippedRooms };
}
