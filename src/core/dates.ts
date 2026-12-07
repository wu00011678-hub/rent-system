/** 日期工具：民國年字串、Excel 序號、台北時區、日期差。一律以 ISO（YYYY-MM-DD）儲存。 */

export function excelSerialToIso(serial: number): string {
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** "0114/08/20" 或 "114/8/20"（民國年）→ "2025-08-20" */
export function rocToIso(text: string): string {
  const m = /^\s*(\d{2,4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})\s*$/.exec(text);
  if (!m) throw new Error(`無法解析民國日期: ${text}`);
  const y = Number(m[1]) + 1911;
  return `${y}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
}

export function isoToRocLabel(iso: string): string {
  const [y, m] = iso.split('-');
  return `${Number(y) - 1911}年${Number(m)}月`;
}

export function taipeiToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(now); // YYYY-MM-DD
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function dayOfMonth(iso: string): number { return Number(iso.slice(8, 10)); }
export function monthOf(iso: string): number { return Number(iso.slice(5, 7)); }
export function periodOf(iso: string): string { return iso.slice(0, 7); }
