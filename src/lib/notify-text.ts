/** 推播文案組合（規格附錄 A）。同一租客同一天的多項通知合併成一則。純函式。 */
import { bankBlock, type BankInfo } from './line/messages';
import type { MessageKind } from '@/core/reminders';

export interface NotifyContext {
  label: string;                 // 仁和路 3A
  monthLabel: string;            // 12 月
  bill?: { rent: number; electricity: number; carry_over: number; adjustment: number; water_fee: number; total: number; hasReading: boolean; deposit?: number; prorate_note?: string | null } | null;
  /** 約定日到了還沒繳的帳單（可能是前幾個月）。文案不提「延後」標註。 */
  dueBills?: { monthLabel: string; owed: number; hasReading: boolean; canUpload?: boolean }[];
  leaseEnd?: string | null;      // ISO
  bank: BankInfo;
}

const fmt = (n: number) => n.toLocaleString('zh-TW');
const roc = (iso: string) => { const [y, m, d] = iso.split('-'); return `${Number(y) - 1911}/${m}/${d}`; };

function billLine(b: NonNullable<NotifyContext['bill']>) {
  const parts = [b.prorate_note ? `租金（${b.prorate_note}）${fmt(b.rent)}` : `租金 ${fmt(b.rent)}`];
  if (b.deposit) parts.push(`押金 ${fmt(b.deposit)}`);
  if (b.electricity) parts.push(`電費 ${fmt(b.electricity)}`);
  if (b.water_fee) parts.push(`水費 ${fmt(b.water_fee)}`);
  if (b.carry_over) parts.push(`前期結轉 ${b.carry_over > 0 ? '' : '−'}${fmt(Math.abs(b.carry_over))}`);
  if (b.adjustment) parts.push(`調整 ${b.adjustment > 0 ? '' : '−'}${fmt(Math.abs(b.adjustment))}`);
  return parts.join('＋');
}

export function composeMessage(kinds: MessageKind[], c: NotifyContext): string {
  const out: string[] = [];
  const bank = bankBlock(c.bank);
  const k = new Set(kinds);
  if (k.has('rent_deferred') && c.dueBills?.length) {
    for (const b of c.dueBills) out.push(b.hasReading
      ? `【${c.label}】提醒您，${b.monthLabel}款項 ${fmt(b.owed)} 元目前尚未收到，請於今天完成匯款，並點選單上傳匯款證明。`
      : b.canUpload ? `【${c.label}】提醒您，${b.monthLabel}租金目前尚未收到。請先點選單「上傳電表度數」拍照上傳，系統算出應繳總額後，於今天完成匯款並上傳匯款證明。`
      : `【${c.label}】提醒您，${b.monthLabel}租金目前尚未收到，請與管理員聯絡確認金額。`);
    const more = c.bill && (k.has('rent_10') || k.has('rent_15') || k.has('rent_22'));
    if (more || c.dueBills.length > 1) out.push('不同月份的款項請分開匯款。');
    if (more) out.push('', '──────');
    else if (bank) out.push('', bank);
  }
  if (k.has('meter_deferred')) {
    if (out.length) out.push('', '──────');
    out.push(`【${c.label}】請拍照上傳 ${c.monthLabel}的電表度數（點選單「上傳電表度數」），系統才能計算並記錄本月的租金與電費金額。`);
  }
  if (k.has('rent_10') && c.bill) {
    if (c.bill.hasReading) out.push(`【${c.label}】${c.monthLabel}租金通知`, billLine(c.bill), `應繳總額：${fmt(c.bill.total)} 元`);
    else out.push(`【${c.label}】${c.monthLabel}租金通知`, `本月租金 ${fmt(c.bill.rent)} 元，電費需待您上傳電表度數後計算。`, '請點選單「上傳電表度數」。');
    if (bank) out.push('', bank);
    out.push('', '若您已繳納，請忽略此訊息。如已匯款，也可點選單「上傳匯款證明」。');
  }
  if ((k.has('rent_15') || k.has('rent_22')) && c.bill) {
    out.push(k.has('rent_22')
      ? `【${c.label}】${c.monthLabel}款項 ${fmt(c.bill.total)} 元仍未收到，請盡速處理並上傳匯款證明。如需協調繳款時間，請與管理員聯絡。`
      : `【${c.label}】提醒您，${c.monthLabel}款項 ${fmt(c.bill.total)} 元目前尚未收到。若已匯款，請點選單上傳匯款證明；如有問題請聯絡管理員。`);
    if (bank) out.push('', bank);
  }
  if (k.has('lease_45') && c.leaseEnd) {
    if (out.length) out.push('', '──────');
    out.push(`【${c.label}】您的租約將於 ${roc(c.leaseEnd)} 到期（剩 45 天）。請問是否續約？請點選下方按鈕回覆。`);
  }
  if (k.has('lease_30') && c.leaseEnd) {
    if (out.length) out.push('', '──────');
    out.push(`【${c.label}】您的租約將於 ${roc(c.leaseEnd)} 到期（剩 30 天）。如已確定續約，請聯絡管理員辦理簽約；如要退租，請盡快告知。`);
  }
  if (k.has('water_1') || k.has('water_8')) {
    if (out.length) out.push('', '──────');
    out.push(`【${c.label}】本期需計算水費，請點選單「上傳水表度數」，填入度數並拍照上傳。`);
  }
  return out.join('\n');
}

/** 45 天提醒附「續約／不續租」按鈕（quick reply，按下以 postback 回傳）。 */
export function leaseQuickReply(leaseId: string) {
  return {
    items: [
      { type: 'action', action: { type: 'postback', label: '續約', data: `lease=${leaseId}&r=renewing`, displayText: '續約' } },
      { type: 'action', action: { type: 'postback', label: '不續租', data: `lease=${leaseId}&r=not_renewing`, displayText: '不續租' } },
    ],
  };
}
