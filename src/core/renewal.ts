/** 線上續約：日期計算與簽名檢查。契約全文見 lease-template.ts。純函式，方便測試。 */

/** 審閱期天數（內政部住宅租賃契約範本：至少三日）。 */
export const REVIEW_DAYS = 3;

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 加 n 年後的前一天：2026-01-01 + 1 年 → 2026-12-31；2/29 起算遇平年取 2/28。 */
export function addYearsMinusOneDay(iso: string, years: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y + years, m - 1, d));
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0); // 2/29 → 2/28
  else target.setUTCDate(target.getUTCDate() - 1);
  return target.toISOString().slice(0, 10);
}

/** 預設續約期間：原約到期隔天起一年。 */
export function defaultRenewalPeriod(oldEnd: string | null, today: string): { start: string; end: string } {
  const start = oldEnd && oldEnd >= today ? addDays(oldEnd, 1) : today;
  return { start, end: addYearsMinusOneDay(start, 1) };
}

/** "2026-01-05" → "民國115年1月5日" */
export function rocLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return `民國${y - 1911}年${m}月${d}日`;
}

/** 簽名圖檢查：data:image/png;base64,...，解碼後 1KB～300KB 且為 PNG。回傳位元組或錯誤訊息。 */
export function parseSignature(dataUrl: string): Uint8Array | string {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return '請先簽名';
  const bytes = Uint8Array.from(Buffer.from(m[1]!, 'base64'));
  const png = [0x89, 0x50, 0x4e, 0x47];
  if (!png.every((b, i) => bytes[i] === b)) return '簽名格式不正確';
  if (bytes.length < 1000) return '簽名太簡短，請重新簽名';
  if (bytes.length > 300_000) return '簽名檔太大，請清除後重簽';
  return bytes;
}
