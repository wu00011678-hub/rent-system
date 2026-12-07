'use client';
import { useState } from 'react';

export const Shell = ({ children }: { children: React.ReactNode }) => (
  <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-navy-50 p-4">{children}</main>
);

export const Header = ({ title, sub }: { title: string; sub: string }) => (
  <header className="rounded-2xl bg-navy-800 p-4 text-white">
    <div className="text-sm text-navy-100">{sub}</div>
    <div className="text-xl font-bold">{title}</div>
  </header>
);

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'warn'; children: React.ReactNode }) {
  const c = tone === 'error' ? 'bg-red-50 text-red-700' : tone === 'warn' ? 'bg-orange-50 text-orange-800' : 'bg-white text-slate-600';
  return <p className={`rounded-xl p-4 ${c}`}>{children}</p>;
}

/** 收款帳戶：帳號旁有「複製帳號」按鈕（規格 4.10）。 */
export function BankCard({ bank }: { bank: { bank_name: string | null; bank_code: string | null; bank_account: string | null; bank_account_holder: string | null } }) {
  const [copied, setCopied] = useState(false);
  if (!bank.bank_account) return <Notice tone="warn">收款帳戶尚未設定，請聯絡管理員。</Notice>;
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="text-sm text-slate-500">匯款帳戶</div>
      <div>{bank.bank_name}{bank.bank_code && `（${bank.bank_code}）`}</div>
      <div>戶名：{bank.bank_account_holder}</div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-xl font-bold tracking-wider">{bank.bank_account}</span>
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(bank.bank_account!); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
          className="rounded-lg bg-navy-700 px-3 py-2 text-sm text-white">{copied ? '已複製' : '複製帳號'}</button>
      </div>
    </div>
  );
}

export const field = 'rounded-xl border border-slate-300 p-3 text-lg';
export const primary = 'rounded-xl bg-brand-500 p-4 text-lg font-bold text-white disabled:opacity-60';
