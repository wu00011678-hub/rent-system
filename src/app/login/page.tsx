import { SubmitButton } from '@/app/SubmitButton';
import { sendReset, signIn } from './actions';
import { RecoveryRedirect } from './RecoveryRedirect';
import { supabaseKeyProblem } from '@/lib/env-check';

const ERR: Record<string, string> = {
  invalid: '帳號或密碼錯誤',
  not_admin: '這個帳號不是管理員，請聯絡擁有者新增',
  config: '系統連不上資料庫（Supabase 金鑰設定可能有誤），請聯絡系統管理者',
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string; forgot?: string; sent?: string }> }) {
  const { e, forgot, sent } = await searchParams;
  const input = 'rounded-lg border border-slate-300 p-3 text-lg';
  const keyProblem = supabaseKeyProblem(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <RecoveryRedirect />
      <h1 className="text-2xl font-bold text-navy-800">租務管理後台</h1>
      {keyProblem && <p className="rounded-lg bg-red-50 p-3 text-red-700">設定錯誤：Vercel 的 NEXT_PUBLIC_SUPABASE_ANON_KEY {keyProblem}。請重新複製金鑰並 Redeploy。</p>}
      {e && ERR[e] && <p className="rounded-lg bg-red-50 p-3 text-red-700">{ERR[e]}</p>}
      {sent && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">如果這個 Email 是管理員帳號，重設密碼信已寄出，請到信箱點連結（約 1 小時內有效）。</p>}
      {forgot ? (
        <form action={sendReset} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-slate-600">管理員 Email</span>
            <input name="email" type="email" required autoComplete="email" className={input} />
          </label>
          <SubmitButton className="rounded-xl bg-brand-500 p-4 text-lg font-bold text-white">寄送重設密碼信</SubmitButton>
          <a href="/login" className="text-center text-sm text-navy-700 underline">回登入</a>
        </form>
      ) : (
        <form action={signIn} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-slate-600">Email</span>
            <input name="email" type="email" required autoComplete="email" className={input} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-slate-600">密碼</span>
            <input name="password" type="password" required autoComplete="current-password" className={input} />
          </label>
          <SubmitButton className="rounded-xl bg-brand-500 p-4 text-lg font-bold text-white active:bg-brand-600">登入</SubmitButton>
          <a href="/login?forgot=1" className="text-center text-sm text-navy-700 underline">忘記密碼？</a>
        </form>
      )}
    </main>
  );
}
