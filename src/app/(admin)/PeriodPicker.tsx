import Link from 'next/link';
import { rocPeriod } from '@/lib/format';

function shift(period: string, delta: number) {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** 月份切換（保留其他查詢參數）。 */
export function PeriodPicker({ path, period, extra = {} }: { path: string; period: string; extra?: Record<string, string | undefined> }) {
  const href = (p: string) => {
    const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v)) as Record<string, string>, period: p });
    return `${path}?${q}`;
  };
  return (
    <div className="flex items-center gap-2">
      <Link href={href(shift(period, -1))} className="rounded-lg bg-white px-3 py-2 text-navy-700 shadow-sm">‹</Link>
      <span className="min-w-28 text-center text-lg font-bold text-navy-800">{rocPeriod(period)}</span>
      <Link href={href(shift(period, 1))} className="rounded-lg bg-white px-3 py-2 text-navy-700 shadow-sm">›</Link>
    </div>
  );
}
