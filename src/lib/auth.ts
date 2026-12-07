import 'server-only';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';

export interface AdminUser { id: string; email: string; role: 'owner' | 'admin' }

/** 取得目前登入的管理員；未登入或不在 admins 表 → 導回登入頁。 */
export async function requireAdmin(): Promise<AdminUser> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data } = await supabase.from('admins').select('id, email, role').eq('id', user.id).maybeSingle();
  if (!data) redirect('/login?e=not_admin');
  return data as AdminUser;
}

export async function requireOwner(): Promise<AdminUser> {
  const me = await requireAdmin();
  if (me.role !== 'owner') throw new Error('只有擁有者可以執行這個操作');
  return me;
}
