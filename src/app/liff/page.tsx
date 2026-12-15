'use client';
import Link from 'next/link';
import { useLiff } from './useLiff';
import { Notice, Shell } from './ui';

/**
 * LIFF 入口（LIFF Endpoint URL 設為 /liff）。
 * liff.line.me/{LIFF ID}/meter 等網址會先到這裡，liff.init 後由 LIFF SDK 轉到對應頁面。
 */
export default function LiffHome() {
  const liff = useLiff();
  if (liff.status === 'error') return <Shell><Notice tone="error">{liff.message}</Notice></Shell>;
  if (liff.status === 'loading') return <Shell><p className="p-4 text-slate-500">載入中…</p></Shell>;
  const items = [
    { href: '/liff/meter', label: '上傳電表', sub: '每月 1～9 日' },
    { href: '/liff/payment', label: '上傳匯款證明', sub: '截圖或貼上網銀文字' },
    { href: '/liff/repair', label: '設備報修', sub: '水電、冷氣、熱水器…' },
    { href: '/liff/renew', label: '續約書', sub: '閱讀與簽署續約書' },
  ];
  return (
    <Shell>
      {items.map((i) => (
        <Link key={i.href} href={i.href} className="rounded-2xl bg-white p-5 shadow-sm">
          <div className="text-xl font-bold text-navy-800">{i.label}</div>
          <div className="text-sm text-slate-500">{i.sub}</div>
        </Link>
      ))}
    </Shell>
  );
}
