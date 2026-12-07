'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';

type Phase = 'verifying' | 'ready' | 'saving' | 'invalid';

/**
 * 重設密碼頁。支援三種 Supabase 重設連結：
 * - #access_token=…&refresh_token=…&type=recovery（從 Supabase 後台按「Send password recovery」）
 * - ?code=…（從登入頁「忘記密碼」寄出，PKCE）
 * - ?token_hash=…&type=recovery（自訂信件範本）
 */
export function ResetForm() {
  const [phase, setPhase] = useState<Phase>('verifying');
  const [error, setError] = useState('');

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const query = new URLSearchParams(window.location.search);
      let err: { message: string } | null = null;
      if (hash.get('error_description') || query.get('error_description')) {
        err = { message: hash.get('error_description') ?? query.get('error_description')! };
      } else if (hash.get('access_token') && hash.get('refresh_token')) {
        ({ error: err } = await supabase.auth.setSession({ access_token: hash.get('access_token')!, refresh_token: hash.get('refresh_token')! }));
      } else if (query.get('code')) {
        ({ error: err } = await supabase.auth.exchangeCodeForSession(query.get('code')!));
      } else if (query.get('token_hash')) {
        ({ error: err } = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: query.get('token_hash')! }));
      } else {
        const { data } = await supabase.auth.getUser();
        if (!data.user) err = { message: 'missing' };
      }
      window.history.replaceState(null, '', '/auth/reset'); // 憑證不要留在網址列
      if (err) { setPhase('invalid'); return; }
      setPhase('ready');
    })();
  }, []);

  async function submit(form: FormData) {
    const pw = String(form.get('password') ?? ''), pw2 = String(form.get('password2') ?? '');
    if (pw.length < 8) return setError('密碼至少 8 個字元');
    if (pw !== pw2) return setError('兩次輸入的密碼不一樣');
    setError(''); setPhase('saving');
    const { error } = await createClient().auth.updateUser({ password: pw });
    if (error) { setError(`設定失敗：${error.message}`); setPhase('ready'); return; }
    window.location.assign('/');
  }

  if (phase === 'verifying') return <p className="text-slate-600">驗證連結中…</p>;
  if (phase === 'invalid') return (
    <div className="flex flex-col gap-3">
      <p className="rounded-lg bg-red-50 p-3 text-red-700">重設連結無效或已過期（連結只能用一次，約 1 小時內有效）。</p>
      <a href="/login?forgot=1" className="text-center text-brand-600 underline">重新寄送重設密碼信</a>
    </div>
  );
  return (
    <form action={submit} className="flex flex-col gap-4">
      {error && <p className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
      <label className="flex flex-col gap-1">
        <span className="text-sm text-slate-600">新密碼（至少 8 個字元）</span>
        <input name="password" type="password" required minLength={8} autoComplete="new-password" className="rounded-lg border border-slate-300 p-3 text-lg" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-slate-600">再輸入一次</span>
        <input name="password2" type="password" required minLength={8} autoComplete="new-password" className="rounded-lg border border-slate-300 p-3 text-lg" />
      </label>
      <button disabled={phase === 'saving'} className="rounded-xl bg-brand-500 p-4 text-lg font-bold text-white disabled:opacity-60">
        {phase === 'saving' ? '儲存中…' : '設定新密碼並登入'}
      </button>
    </form>
  );
}
