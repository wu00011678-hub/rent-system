import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';

export interface AdminUser { id: string; email: string; role: 'owner' | 'admin' }

/**
 * 取得目前登入的管理員；未登入或不在 admins 表 → 導回登入頁。
 * 以 cache() 讓同一次請求（layout＋page）只查一次；getClaims() 在 Supabase 使用非對稱金鑰時
 * 於本機驗證 JWT，不必每次連 Auth 伺服器。
 */
export const requireAdmin = cache(async (): Promise<AdminUser> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) redirect('/login');
  const { data } = await supabase.from('admins').select('id, email, role').eq('id', uid).maybeSingle();
  if (!data) redirect('/login?e=not_admin');
  return data as AdminUser;
});

export async function requireOwner(): Promise<AdminUser> {
  const me = await requireAdmin();
  if (me.role !== 'owner') throw new Error('只有擁有者可以執行這個操作');
  return me;
}
