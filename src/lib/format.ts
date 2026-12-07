import { taipeiToday } from '@/core/dates';

export const money = (n: number | null | undefined) => (n ?? 0).toLocaleString('zh-TW');

/** "2026-10" → "115年10月" */
export function rocPeriod(period: string): string {
  const [y, m] = period.split('-');
  return `${Number(y) - 1911}年${Number(m)}月`;
}

/** "2026-08-20" → "115/08/20"；空值回傳空字串 */
export function rocDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${Number(y) - 1911}/${m}/${d}`;
}

export const currentPeriod = () => taipeiToday().slice(0, 7);

export function isPeriod(s: string | undefined): s is string {
  return !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export const STATUS_LABEL: Record<string, string> = {
  draft: '待度數', issued: '未繳', submitted: '待核對', partial: '短繳', paid: '已繳',
};
