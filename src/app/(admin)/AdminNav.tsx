'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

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

/** 房間頁（/units/…）是從「租客」點進去的，所以也算在「租客」底下 */
function sectionOf(pathname: string) {
  if (pathname.startsWith('/units/')) return '/tenants';
  return NAV.find((n) => n.href !== '/' && (pathname === n.href || pathname.startsWith(`${n.href}/`)))?.href ?? '/';
}

/** 後台選單：電腦版在最上方、手機版在最下方；目前所在的選項為橘色 */
export function AdminNav() {
  const pathname = usePathname();
  // 一按下就先變橘色，不必等新頁面載入完成
  const [pressed, setPressed] = useState<string | null>(null);
  const active = pressed ?? sectionOf(pathname);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => setPressed(null), [pathname]);

  // 手機版選單可左右滑動：把目前選項捲到看得到的位置（只動選單，不動頁面）
  useEffect(() => {
    const nav = navRef.current;
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !el) return;
    const n = nav.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    if (e.left < n.left || e.right > n.right) nav.scrollLeft += e.left - n.left - (n.width - e.width) / 2;
  }, [active]);

  return (
    <nav ref={navRef} aria-label="後台選單" className="fixed inset-x-0 bottom-0 z-10 flex overflow-x-auto border-t border-slate-200 bg-white md:static md:flex-wrap md:gap-2 md:border-0 md:bg-transparent md:px-4 md:pt-3">
      {NAV.map((n) => {
        const on = n.href === active;
        return (
          <Link
            key={n.href}
            href={n.href}
            onNavigate={() => setPressed(n.href)}
            aria-current={on ? 'page' : undefined}
            className={`min-w-16 flex-auto shrink-0 whitespace-nowrap px-3 py-4 text-center text-lg font-bold md:flex-none md:rounded-lg md:px-4 md:py-2.5 md:text-xl ${on ? 'bg-brand-500 text-white' : 'text-navy-700 md:bg-white md:hover:bg-navy-100'}`}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
