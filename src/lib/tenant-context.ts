import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { verifyLiffIdToken } from './line/verify-id-token';
import { createAdminClient } from './supabase/admin';
import { BANK_COLS, bankForRoom, type FloorBankAccount } from './bank';
export { previousReading } from './meter';

export interface TenantContext {
  db: SupabaseClient;
  tenant: { id: string; name: string; unit_id: string };
  unit: { id: string; room_no: string; type: 'room' | 'shop'; base_rent: number; building: { name: string; bank_name: string | null; bank_code: string | null; bank_account: string | null; bank_account_holder: string | null } };
  period: string; today: string;
}

const AUTH_MSG = {
  A1: '無法取得 LINE 身分，請關閉此頁後從選單重新開啟',
  A2: '系統尚未設定 LINE Login Channel ID，請聯絡管理員',
  A3: 'LINE 身分驗證失敗，請聯絡管理員',
} as const;

/** LIFF API 共用：驗證 ID Token → 找出已綁定的在租租客與房間。失敗回傳 401 Response（含原因代碼）。 */
export async function tenantFromRequest(req: Request): Promise<TenantContext | Response> {
  const auth = req.headers.get('authorization');
  const v = await verifyLiffIdToken(auth?.startsWith('Bearer ') ? auth.slice(7) : null);
  if (!v.ok) {
    console.warn('[liff-auth]', v.code, v.detail ?? '');
    return Response.json({ error: `${AUTH_MSG[v.code]}（代碼 ${v.code}${v.detail ? '：' + v.detail : ''}）`, code: v.code }, { status: 401 });
  }
  const userId = v.userId;
  const db = createAdminClient();
  const { data: rows, error } = await db.from('tenants')
    .select(`id, name, unit_id, units(id, room_no, type, base_rent, buildings(name, ${BANK_COLS}))`)
    .eq('line_user_id', userId).eq('is_active', true).limit(1);
  if (error) return Response.json({ error: '系統忙碌，請稍後再試（代碼 A5）', code: 'A5' }, { status: 500 });
  const data = rows?.[0];
  if (!data) {
    console.warn('[liff-auth] A4 not bound', userId.slice(-6));
    return Response.json({ error: `這個 LINE 帳號尚未綁定，請先在聊天室傳送綁定文字（例如：仁和路3A5011）完成綁定（代碼 A4・${userId.slice(-6)}）`, code: 'A4' }, { status: 401 });
  }
  const u = data.units as unknown as Omit<TenantContext['unit'], 'building'> & { buildings: TenantContext['unit']['building'] & { floor_bank_accounts?: FloorBankAccount[] | null } };
  const today = taipeiToday();
  return {
    db, tenant: { id: data.id, name: data.name, unit_id: data.unit_id },
    unit: { id: u.id, room_no: u.room_no, type: u.type, base_rent: u.base_rent, building: { name: u.buildings.name, ...bankForRoom(u.buildings, u.room_no) } },
    period: today.slice(0, 7), today,
  };
}

export async function getSetting<T>(db: SupabaseClient, key: string, fallback: T): Promise<T> {
  const { data } = await db.from('settings').select('value').eq('key', key).maybeSingle();
  return (data?.value ?? fallback) as T;
}
