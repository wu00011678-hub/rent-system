/** LINE 訊息文案（規格附錄 A）。純函式，方便測試。 */

export interface BankInfo {
  bank_name: string | null; bank_code: string | null; bank_account: string | null; bank_account_holder: string | null;
}

/** 銀行、戶名、帳號各占一行，帳號單獨一行方便長按複製（規格 4.10）。 */
export function bankBlock(b: BankInfo): string | null {
  if (!b.bank_account) return null;
  return [`匯款帳戶：${b.bank_name ?? ''}${b.bank_code ? `（${b.bank_code}）` : ''}`, `戶名：${b.bank_account_holder ?? ''}`, '帳號：', b.bank_account].join('\n');
}

export function welcomeText(example = '仁和路3A5011'): string {
  return [
    '歡迎加入！請先完成身分綁定 🙂',
    '',
    '請傳送：地址關鍵字＋房號＋手機後四碼',
    `例如：${example}`,
    '（＝仁和路、3A 房、手機末四碼 5011）',
    '',
    '店面請用「店面」代替房號，例如：北成路店面5011',
  ].join('\n');
}

export function bindSuccessText(building: string, roomNo: string, name: string, bank: BankInfo): string {
  const lines = [`綁定成功：${building} ${roomNo} ${name}`];
  const b = bankBlock(bank);
  if (b) lines.push('', b);
  lines.push('', '每月 1～9 日請上傳電表度數：點選單「上傳電表」或傳「電表」。');
  return lines.join('\n');
}

export const LOCKED_TEXT = '嘗試次數過多，請 15 分鐘後再試，或聯絡管理員。';
export const ALREADY_BOUND_ELSEWHERE = '資料不符，請確認格式，或聯絡管理員';

export interface BillSummary {
  period: string; rent: number; electricity: number; carry_over: number; adjustment: number; water_fee: number;
  total: number; status: string; hasReading: boolean;
  deposit?: number; prorate_note?: string | null; kind?: string;
}

const fmt = (n: number) => n.toLocaleString('zh-TW');

/** 帳單查詢（回覆訊息，不佔推播額度）。 */
export function billText(label: string, monthLabel: string, bill: BillSummary | null, bank: BankInfo): string {
  if (!bill) return `【${label}】${monthLabel}帳單尚未產生。`;
  const lines = [`【${label}】${monthLabel}帳單`];
  if (!bill.hasReading) {
    lines.push(`本月租金 ${fmt(bill.rent)} 元，電費需待您上傳電表度數後計算。`, '請點選單「上傳電表度數」。');
  } else {
    if (bill.kind === 'move_in') lines[0] += '（入住首期）';
    const parts = [bill.prorate_note ? `租金（${bill.prorate_note}）${fmt(bill.rent)}` : `租金 ${fmt(bill.rent)}`];
    if (bill.deposit) parts.push(`押金 ${fmt(bill.deposit)}`);
    if (bill.electricity) parts.push(`電費 ${fmt(bill.electricity)}`);
    if (bill.water_fee) parts.push(`水費 ${fmt(bill.water_fee)}`);
    if (bill.carry_over) parts.push(`前期結轉 ${bill.carry_over > 0 ? '+' : '−'}${fmt(Math.abs(bill.carry_over))}`);
    if (bill.adjustment) parts.push(`調整 ${bill.adjustment > 0 ? '+' : '−'}${fmt(Math.abs(bill.adjustment))}`);
    lines.push(parts.join('＋'), `應繳總額：${fmt(bill.total)} 元`);
    const status: Record<string, string> = { paid: '已收款，謝謝！', submitted: '已收到您的匯款回報，待管理員核對。', partial: '目前為部分繳納。' };
    if (status[bill.status]) lines.push(status[bill.status]!);
  }
  const b = bankBlock(bank);
  if (b && bill.status !== 'paid') lines.push('', b);
  return lines.join('\n');
}

export function boundHelpText(label: string): string {
  return `您已綁定 ${label}。\n傳「帳單」可查詢本月應繳金額，傳「電表」可上傳電表度數與照片（每月 1～9 日）。`;
}
