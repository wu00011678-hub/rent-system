/** 線上續約：續約書全文與日期計算。純函式，方便測試。 */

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

const money = (n: number) => n.toLocaleString('zh-TW');

export interface RenewalTerms {
  landlordName: string;
  tenantNames: string[];
  place: string;                 // 例如「仁和路 3A」
  oldStart: string | null; oldEnd: string | null; oldDeposit: number | null;
  start: string; end: string; rent: number; deposit: number | null;
  dueDay: number;
  extraTerms: string;
  sentOn: string;                // 送出（租客收到）日
  reviewUntil: string;
}

/** 續約書全文（純文字，每段一行）。送出時存成快照並計算指紋，簽名後不再變動。 */
export function renewalBody(t: RenewalTerms): string {
  const tenants = t.tenantNames.join('、');
  const oldPeriod = t.oldStart && t.oldEnd ? `於${rocLong(t.oldStart)}至${rocLong(t.oldEnd)}` : '';
  let depositLine: string;
  if (t.deposit == null) depositLine = '押金依原契約約定，原已交付之押金繼續作為本續約之押金。';
  else if (t.oldDeposit != null && t.deposit === t.oldDeposit) depositLine = `押金新臺幣${money(t.deposit)}元整，沿用原契約已交付之押金，乙方無須另行繳納。`;
  else if (t.oldDeposit != null) depositLine = `押金調整為新臺幣${money(t.deposit)}元整（原契約押金${money(t.oldDeposit)}元），差額由雙方於續約租期開始前結清。`;
  else depositLine = `押金新臺幣${money(t.deposit)}元整。`;
  const extra = t.extraTerms.trim();
  const items = [
    `雙方${oldPeriod}就上列租賃標的所簽訂之租賃契約（以下稱原契約），經雙方同意續約。`,
    `續約租期：自${rocLong(t.start)}起至${rocLong(t.end)}止。`,
    `每月租金新臺幣${money(t.rent)}元整，乙方應於每月${t.dueDay}日前繳納。電費、水費等依原契約約定計收。`,
    depositLine,
    `其他約定事項：${extra || '無'}`,
    '除本續約書所列事項外，其餘權利義務悉依原契約之約定。原契約與本續約書不一致者，以本續約書為準。',
    '雙方同意依電子簽章法以電子方式簽署本續約書，並同意以 LINE 傳送本續約書及相關通知；電子簽章與親筆簽名具有相同效力。本續約書經雙方簽署完成後，由系統產生 PDF 檔傳送雙方各自留存。',
    `乙方確認已於${rocLong(t.sentOn)}收到本續約書全文，並享有至少${REVIEW_DAYS}日之審閱期間（至${rocLong(t.reviewUntil)}）。`,
  ];
  const n = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  return [
    '房屋租賃續約書',
    `出租人（甲方）：${t.landlordName}`,
    `承租人（乙方）：${tenants}`,
    `租賃標的：${t.place}`,
    '',
    ...items.map((s, i) => `${n[i]}、${s}`),
  ].join('\n');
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
