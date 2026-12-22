import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isLocked } from '@/core/binding';
import { LOCKED_TEXT } from './line/messages';

/** 檢視者：只收每晚管理摘要的人，沒有後台帳號（digest_viewers 表）。 */
export interface Viewer { id: string; name: string; line_user_id: string }

export const VIEWER_CODE_HOURS = 24;
export const VIEWER_HELP = '您已設定為接收管理摘要。\n・每天晚上 8 點會自動收到（沒有事項時不發送）\n・隨時傳「摘要」可查看目前狀況';

export async function boundViewers(db: SupabaseClient): Promise<Viewer[]> {
  const { data } = await db.from('digest_viewers').select('id, name, line_user_id').not('line_user_id', 'is', null);
  return (data ?? []) as Viewer[];
}

export async function isViewer(db: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await db.from('digest_viewers').select('id').eq('line_user_id', userId).maybeSingle();
  return !!data;
}

/** 處理「摘要綁定 123456」；不是這種文字時回傳 null，否則回傳要回覆的文字。 */
export async function bindViewer(db: SupabaseClient, userId: string, text: string): Promise<string | null> {
  const m = /^摘要綁定\s*(\d{6})$/.exec(text);
  if (!m) return null;
  // 與租客綁定共用失敗紀錄：15 分鐘內失敗 5 次即鎖定，避免猜碼
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: fails } = await db.from('binding_attempts').select('at').eq('line_user_id', userId).eq('success', false).gte('at', since);
  if (isLocked((fails ?? []).map((f) => Date.parse(f.at)), Date.now())) return LOCKED_TEXT;

  if (await isViewer(db, userId)) return VIEWER_HELP;
  const { data: v } = await db.from('digest_viewers').select('id, bind_expires').eq('bind_code', m[1]).maybeSingle();
  if (!v || !v.bind_expires || Date.parse(v.bind_expires) < Date.now()) {
    await db.from('binding_attempts').insert({ line_user_id: userId, success: false });
    return '綁定碼錯誤或已過期，請向管理員索取新的綁定碼。';
  }
  const { error } = await db.from('digest_viewers')
    .update({ line_user_id: userId, bind_code: null, bind_expires: null, bound_at: new Date().toISOString() }).eq('id', v.id);
  if (error) return '綁定失敗，請稍後再試。';
  await db.from('audit_log').insert({ actor: null, action: 'viewer.line_bound', target: v.id, after: { line_user_id: userId } });
  return `綁定成功！\n${VIEWER_HELP}`;
}
