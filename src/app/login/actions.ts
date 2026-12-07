'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export async function signIn(form: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(form.get('email') ?? ''),
    password: String(form.get('password') ?? ''),
  });
  if (error) redirect('/login?e=invalid');
  redirect('/');
}

/** 寄送重設密碼信。不論 Email 是否存在都顯示同樣訊息，避免被試探帳號。 */
export async function sendReset(form: FormData) {
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(String(form.get('email') ?? '').trim(), { redirectTo: `${origin}/auth/reset` });
  redirect('/login?sent=1');
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}
