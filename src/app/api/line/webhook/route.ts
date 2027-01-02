import { createAdminClient } from '@/lib/supabase/admin';
import { unitCotenantFee } from '@/lib/cotenant';
import { verifyLineSignature } from '@/lib/line/signature';
import { reply } from '@/lib/line/client';
import { BIND_FAIL_MESSAGE, isLocked, matchTenant, parseBinding } from '@/core/binding';
import { taipeiToday } from '@/core/dates';
import type { Building, Tenant, Unit } from '@/core/types';
import { buildDigest } from '@/lib/digest';
import { handleTaskPostback, openTasks } from '@/lib/admin-tasks';
import { taskMessage } from '@/core/tasks';
import { bindViewer, isViewer, VIEWER_HELP } from '@/lib/viewer';
import { BANK_COLS, bankForRoom } from '@/lib/bank';
import { billText, bindSuccessText, boundHelpText, LOCKED_TEXT, welcomeText, type BankInfo } from '@/lib/line/messages';

export const maxDuration = 20;

interface LineEvent {
  type: string; replyToken?: string;
  source?: { type: string; userId?: string };
  message?: { type: string; text?: string };
  postback?: { data: string };
}

/**
 * LINE webhook（規格 3.1、4.1）：驗證簽章後處理
 * follow → 歡迎訊息；unfollow → 標記無法推播；文字 → 未綁定者做綁定，已綁定者查帳單或說明。
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyLineSignature(raw, req.headers.get('x-line-signature'), process.env.LINE_CHANNEL_SECRET ?? '')) {
    return new Response('bad signature', { status: 401 });
  }
  const { events = [] } = JSON.parse(raw) as { events?: LineEvent[] };
  // 逐一處理；單一事件出錯不影響其他事件，且一律回 200 避免 LINE 重送
  for (const ev of events) {
    try { await handle(ev); } catch (e) { console.error('webhook event failed', ev.type, e); }
  }
  return Response.json({ ok: true });
}

async function handle(ev: LineEvent) {
  const userId = ev.source?.type === 'user' ? ev.source.userId : undefined;
  if (!userId) return;
  const db = createAdminClient();

  if (ev.type === 'unfollow') {
    await db.from('tenants').update({ line_status: 'blocked' }).eq('line_user_id', userId);
    return;
  }
  if (ev.type === 'follow') {
    await db.from('tenants').update({ line_status: 'active' }).eq('line_user_id', userId);
    const { data: bound } = await db.from('tenants').select('id, name, units(room_no, buildings(name))').eq('line_user_id', userId).eq('is_active', true).maybeSingle();
    if (ev.replyToken) await reply(ev.replyToken, [{ type: 'text', text: bound ? boundHelpText(label(bound)) : await isViewer(db, userId) ? VIEWER_HELP : welcomeText() }]);
    return;
  }
  if (ev.type === 'postback' && ev.postback && ev.replyToken) {
    const taskReply = await handleTaskPostback(db, userId, ev.postback.data);
    if (taskReply) { await reply(ev.replyToken, [{ type: 'text', text: taskReply }]); return; }
    await handleRenewal(db, userId, ev.postback.data, ev.replyToken);
    return;
  }
  if (ev.type !== 'message' || ev.message?.type !== 'text' || !ev.replyToken) return;
  const text = ev.message.text ?? '';

  // 管理員：綁定碼與查詢摘要（回覆不計推播額度）
  if (await handleAdmin(db, userId, text.normalize('NFKC').trim(), ev.replyToken)) return;

  // 檢視者：「摘要綁定 123456」
  const viewerReply = await bindViewer(db, userId, text.normalize('NFKC').trim());
  if (viewerReply) { await reply(ev.replyToken, [{ type: 'text', text: viewerReply }]); return; }

  // 已綁定：查帳單或顯示說明
  const { data: me } = await db.from('tenants')
    .select(`id, name, unit_id, units(room_no, buildings(name, ${BANK_COLS}))`)
    .eq('line_user_id', userId).eq('is_active', true).maybeSingle();
  if (me) {
    const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
    if (/電表|度數|抄表/.test(text) && liffId) {
      await reply(ev.replyToken, [{ type: 'text', text: `請點下方連結上傳本月電表度數與照片（每月 1～9 日開放）：\nhttps://liff.line.me/${liffId}` }]);
      return;
    }
    if (/續約書|簽約|簽名/.test(text) && liffId) {
      await reply(ev.replyToken, [{ type: 'text', text: `請點下方連結閱讀或簽署續約書：\nhttps://liff.line.me/${liffId}/renew` }]);
      return;
    }
    if (/合約|租約|到期/.test(text)) {
      const { data: lease } = await db.from('leases').select('start_date, end_date, rent, renewal_status').eq('unit_id', me.unit_id).eq('status', 'active')
        .order('end_date', { ascending: false }).limit(1).maybeSingle();
      const fee = await unitCotenantFee(db, me.unit_id);
      const roc = (d: string | null) => (d ? `${Number(d.slice(0, 4)) - 1911}/${d.slice(5, 7)}/${d.slice(8, 10)}` : '—');
      const days = lease?.end_date ? Math.round((Date.parse(lease.end_date) - Date.parse(taipeiToday())) / 86_400_000) : null;
      await reply(ev.replyToken, [{ type: 'text', text: lease
        ? `【${label(me)}】我的合約\n租期：${roc(lease.start_date)}～${roc(lease.end_date)}${days != null && days >= 0 ? `（剩 ${days} 天）` : ''}\n月租金：${(lease.rent + fee).toLocaleString('zh-TW')} 元${fee ? `（含共同承租人加價 ${fee.toLocaleString('zh-TW')} 元）` : ''}\n如需續約或退租，請聯絡管理員。`
        : `【${label(me)}】查不到有效合約，請聯絡管理員。` }]);
      return;
    }
    if (/聯絡管理員|找管理員|客服/.test(text)) {
      await reply(ev.replyToken, [{ type: 'text', text: '已收到，請直接在這裡留言說明您的問題，管理員看到後會盡快回覆您。\n若是設備故障，請改用選單「設備報修」，處理進度會通知您。' }]);
      return;
    }
    if (/帳單|繳費|租金|多少/.test(text)) {
      const period = taipeiToday().slice(0, 7);
      const { data: bill } = await db.from('bills').select('*').eq('unit_id', me.unit_id).eq('period', period).neq('kind', 'final').maybeSingle();
      const unit = me.units as unknown as { room_no: string; buildings: BankInfo & { name: string } };
      await reply(ev.replyToken, [{ type: 'text', text: billText(label(me), `${Number(period.slice(5))} 月`,
        bill ? { ...bill, hasReading: bill.status !== 'draft' || unit.room_no === '店面' || bill.kind === 'move_in' } : null, bankForRoom(unit.buildings, unit.room_no)) }]);
    } else {
      await reply(ev.replyToken, [{ type: 'text', text: boundHelpText(label(me)) }]);
    }
    return;
  }

  // 未綁定：鎖定檢查（15 分鐘內失敗 5 次）
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: fails } = await db.from('binding_attempts').select('at').eq('line_user_id', userId).eq('success', false).gte('at', since);
  if (isLocked((fails ?? []).map((f) => Date.parse(f.at)), Date.now())) {
    await reply(ev.replyToken, [{ type: 'text', text: LOCKED_TEXT }]);
    return;
  }

  const { data: bRows } = await db.from('buildings').select(`id, name, address_keyword, ${BANK_COLS}`);
  const buildings: Building[] = (bRows ?? []).map((b) => ({ id: b.id, addressKeyword: b.address_keyword }));
  const parsed = parseBinding(text, buildings);
  let tenant: Tenant | null = null;
  if (parsed.ok) {
    const [{ data: uRows }, { data: tRows }] = await Promise.all([
      db.from('units').select('id, building_id, room_no, type').eq('building_id', parsed.value.building.id),
      db.from('tenants').select('id, unit_id, name, phone_last4, line_user_id, line_status, is_primary_contact, is_active, units!inner(building_id)')
        .eq('units.building_id', parsed.value.building.id).eq('is_active', true),
    ]);
    const units: Unit[] = (uRows ?? []).map((u) => ({ id: u.id, buildingId: u.building_id, roomNo: u.room_no, type: u.type }));
    const tenants: Tenant[] = (tRows ?? []).map((t) => ({
      id: t.id, unitId: t.unit_id, name: t.name, phoneLast4: t.phone_last4, lineUserId: t.line_user_id,
      lineStatus: t.line_status, isPrimaryContact: t.is_primary_contact, isActive: t.is_active,
    }));
    tenant = matchTenant(parsed.value, units, tenants);
    // 一位租客只能綁一個 LINE；重新綁定需管理員先解除（規格 4.1）
    if (tenant?.lineUserId && tenant.lineUserId !== userId) tenant = null;
  }

  if (!tenant || !parsed.ok) {
    if (!looksLikeBinding(text)) { // 閒聊不算失敗次數，回說明
      await reply(ev.replyToken, [{ type: 'text', text: await isViewer(db, userId) ? VIEWER_HELP : welcomeText() }]);
      return;
    }
    await db.from('binding_attempts').insert({ line_user_id: userId, success: false });
    await reply(ev.replyToken, [{ type: 'text', text: BIND_FAIL_MESSAGE }]); // 不透露是哪一段錯誤
    return;
  }

  const { error } = await db.from('tenants').update({ line_user_id: userId, bound_at: new Date().toISOString(), line_status: 'active' }).eq('id', tenant.id).is('line_user_id', null);
  if (error) { // 例如此 LINE 帳號已綁定別人（line_user_id 唯一）
    await db.from('binding_attempts').insert({ line_user_id: userId, success: false });
    await reply(ev.replyToken, [{ type: 'text', text: BIND_FAIL_MESSAGE }]);
    return;
  }
  await db.from('binding_attempts').insert({ line_user_id: userId, success: true });
  await db.from('audit_log').insert({ actor: null, action: 'tenant.line_bound', target: tenant.id, after: { line_user_id: userId } });
  const b = (bRows ?? []).find((x) => x.id === parsed.value.building.id)!;
  await reply(ev.replyToken, [{ type: 'text', text: bindSuccessText(b.name, parsed.value.roomNo, tenant.name, bankForRoom(b, parsed.value.roomNo)) }]);
}

/** 看起來像綁定文字（有 4 碼數字）才算失敗次數的錯誤訊息；閒聊則回歡迎說明。 */
function looksLikeBinding(text: string) { return /\d{4}/.test(text.normalize('NFKC')); }

function label(t: { units: unknown }) {
  const u = t.units as { room_no: string; buildings: { name: string } };
  return `${u.buildings.name} ${u.room_no}`;
}

/** 合約 45 天提醒的「續約／不續租」按鈕（規格 4.5）。只接受該租客自己房間的合約。 */
async function handleRenewal(db: ReturnType<typeof createAdminClient>, userId: string, data: string, replyToken: string) {
  const p = new URLSearchParams(data);
  const leaseId = p.get('lease'), choice = p.get('r');
  if (!leaseId || (choice !== 'renewing' && choice !== 'not_renewing')) return;
  const { data: me } = await db.from('tenants').select('id, unit_id').eq('line_user_id', userId).eq('is_active', true).maybeSingle();
  if (!me) return;
  const { data: lease } = await db.from('leases').select('id, renewal_status').eq('id', leaseId).eq('unit_id', me.unit_id).eq('status', 'active').maybeSingle();
  if (!lease) { await reply(replyToken, [{ type: 'text', text: '找不到這份合約，請聯絡管理員。' }]); return; }
  await db.from('leases').update({ renewal_status: choice }).eq('id', leaseId);
  await db.from('audit_log').insert({ actor: null, action: 'lease.renewal_reply', target: leaseId, before: { renewal_status: lease.renewal_status }, after: { renewal_status: choice, by_tenant: me.id } });
  await reply(replyToken, [{ type: 'text', text: choice === 'renewing'
    ? '已收到：您要續約。管理員會再與您確認日期並辦理簽約。'
    : '已收到：您不續租。請於到期前與管理員約定退租點交時間。如改變心意，請聯絡管理員。' }]);
}

/** 管理員綁定（後台「設定」產生 6 碼，15 分鐘內有效）與「摘要」查詢。有處理回傳 true。 */
async function handleAdmin(db: ReturnType<typeof createAdminClient>, userId: string, text: string, replyToken: string): Promise<boolean> {
  const m = /^管理員綁定\s*(\d{6})$/.exec(text);
  if (m) {
    const { data: admin } = await db.from('admins').select('id, email, line_bind_expires').eq('line_bind_code', m[1]).maybeSingle();
    if (!admin || !admin.line_bind_expires || Date.parse(admin.line_bind_expires) < Date.now()) {
      await reply(replyToken, [{ type: 'text', text: '綁定碼錯誤或已過期，請到後台「設定」重新產生。' }]);
      return true;
    }
    await db.from('admins').update({ line_user_id: null }).eq('line_user_id', userId); // 同一個 LINE 只綁一位管理員
    const { error } = await db.from('admins').update({ line_user_id: userId, line_bind_code: null, line_bind_expires: null }).eq('id', admin.id);
    if (error) { await reply(replyToken, [{ type: 'text', text: '綁定失敗，請稍後再試。' }]); return true; }
    await db.from('audit_log').insert({ actor: admin.id, action: 'admin.line_bound', target: admin.id, after: { line_user_id: userId } });
    await reply(replyToken, [{ type: 'text', text: '管理員通知綁定成功！\n・每天晚上 8 點會收到管理摘要（沒有事項時不發送）\n・租客回報「緊急」報修會立即通知您\n・隨時傳「摘要」可查看目前待處理事項\n・傳「提醒事項」可查看並完成自己的提醒' }]);
    return true;
  }
  if (/^(摘要|管理摘要|今日摘要)$/.test(text)) {
    const { data: admin } = await db.from('admins').select('id').eq('line_user_id', userId).maybeSingle();
    if (!admin && !await isViewer(db, userId)) return false;
    const d = await buildDigest(db, new Date(Date.now() - 24 * 3600_000));
    await reply(replyToken, [{ type: 'text', text: admin ? d.text : d.viewerText }]);
    return true;
  }
  if (/^(提醒事項|待辦|待辦事項)$/.test(text)) {
    const { data: admin } = await db.from('admins').select('id').eq('line_user_id', userId).maybeSingle();
    if (!admin) return false;
    const tasks = await openTasks(db);
    await reply(replyToken, [tasks.length ? taskMessage(tasks, '提醒事項') : { type: 'text', text: '目前沒有提醒事項，可到後台「提醒事項」新增。' }]);
    return true;
  }
  return false;
}
