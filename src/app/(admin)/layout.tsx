import { SubmitButton } from '@/app/SubmitButton';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { signOut } from '../login/actions';

const NAV = [
  { href: '/', label: '總覽' },
  { href: '/bills', label: '月度總表' },
  { href: '/meters', label: '電表' },
  { href: '/payments', label: '收款' },
  { href: '/repairs', label: '報修' },
  { href: '/tenants', label: '租客' },
  { href: '/tasks', label: '提醒事項' },
  { href: '/notifications', label: '通知' },
  { href: '/buildings', label: '棟別' },
  { href: '/settings', label: '設定' },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  return (
    <div className="min-h-dvh pb-20 md:pb-0">
      <header className="sticky top-0 z-10 flex items-center justify-between bg-navy-800 px-4 py-3 text-white">
        <span className="font-bold">租務管理後台</span>
        <form action={signOut} className="flex items-center gap-3 text-sm">
          <span className="hidden text-navy-100 sm:inline">{me.email}（{me.role === 'owner' ? '擁有者' : '管理員'}）</span>
          <SubmitButton className="rounded-lg border border-navy-100/40 px-3 py-1">登出</SubmitButton>
        </form>
      </header>
      <nav className="fixed inset-x-0 bottom-0 z-10 flex overflow-x-auto border-t border-slate-200 bg-white md:static md:flex md:gap-2 md:border-0 md:bg-transparent md:px-4 md:pt-3">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className="min-w-16 flex-1 shrink-0 whitespace-nowrap px-2 py-4 text-center text-sm font-medium text-navy-700 md:flex-none md:rounded-lg md:bg-white md:px-4 md:py-2">
            {n.label}
          </Link>
        ))}
      </nav>
      <main className="mx-auto max-w-6xl p-4">{children}</main>
    </div>
  );
}
