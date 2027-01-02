/** 線上續約：日期計算與簽名檢查。契約全文見 lease-template.ts。純函式，方便測試。 */

/**
 * 審閱期天數。內政部範本為至少三日；Carl 於 2026-12-15 決定續約不設審閱期（收到即可簽），設 0。
 * 要恢復時改成 3：契約第四十六條、LINE 通知、簽名頁會自動帶出審閱期。
 */
export const REVIEW_DAYS: number = 0;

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

/** 預設續約期間：原約到期隔天起一年（即使原約已過期也接在到期隔天，合約不中斷）。沒有原約才從今天起。 */
export function defaultRenewalPeriod(oldEnd: string | null, today: string): { start: string; end: string } {
  const start = oldEnd ? addDays(oldEnd, 1) : today;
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

export interface PartyInput { id_number: string; phone: string; address: string; emergency_name?: string; emergency_phone?: string }

/** 立契約人資料檢查（身分證／居留證號、電話、住址；承租人另需緊急聯絡人）。回傳整理後資料或錯誤訊息。 */
export function parseParty(raw: Partial<Record<keyof PartyInput, unknown>>, withEmergency: boolean): PartyInput | string {
  const s = (v: unknown, max: number) => String(v ?? '').normalize('NFKC').trim().slice(0, max);
  const id = s(raw.id_number, 10).toUpperCase();
  const phone = s(raw.phone, 20).replace(/[\s()]/g, '');
  const address = s(raw.address, 200);
  if (!/^[A-Z][12ABCD89]\d{8}$/.test(id)) return '身分證號碼格式不正確（例如 A123456789）';
  if (!/^\+?[0-9-]{8,15}$/.test(phone)) return '電話格式不正確';
  if (address.length < 5) return '請填寫住址';
  const out: PartyInput = { id_number: id, phone, address };
  if (withEmergency) {
    const en = s(raw.emergency_name, 50), ep = s(raw.emergency_phone, 20).replace(/[\s()]/g, '');
    if (!en) return '請填寫緊急聯絡人';
    if (!/^\+?[0-9-]{8,15}$/.test(ep)) return '緊急聯絡人電話格式不正確';
    out.emergency_name = en; out.emergency_phone = ep;
  }
  return out;
}
