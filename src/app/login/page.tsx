import { signIn } from './actions';

const ERR: Record<string, string> = {
  invalid: '帳號或密碼錯誤',
  not_admin: '這個帳號不是管理員，請聯絡擁有者新增',
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-bold text-navy-800">租務管理後台</h1>
      {e && ERR[e] && <p className="rounded-lg bg-red-50 p-3 text-red-700">{ERR[e]}</p>}
      <form action={signIn} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm text-slate-600">Email</span>
          <input name="email" type="email" required autoComplete="email" className="rounded-lg border border-slate-300 p-3 text-lg" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm text-slate-600">密碼</span>
          <input name="password" type="password" required autoComplete="current-password" className="rounded-lg border border-slate-300 p-3 text-lg" />
        </label>
        <button className="rounded-xl bg-brand-500 p-4 text-lg font-bold text-white active:bg-brand-600">登入</button>
      </form>
    </main>
  );
}
