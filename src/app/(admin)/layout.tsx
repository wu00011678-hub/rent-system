import { SubmitButton } from '@/app/SubmitButton';
import { requireAdmin } from '@/lib/auth';
import { signOut } from '../login/actions';
import { AdminNav } from './AdminNav';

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
      <AdminNav />
      <main className="mx-auto max-w-6xl p-4">{children}</main>
    </div>
  );
}
