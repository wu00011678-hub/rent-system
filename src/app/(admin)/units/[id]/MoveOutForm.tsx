'use client';
import { useState } from 'react';
import { SubmitButton } from '@/app/SubmitButton';
import { pickReading, settleMoveOut, type SettlementBill } from '@/core/tenancy';
import { settleMoveOutAction } from '../tenancy-actions';

const input = 'rounded-lg border border-slate-300 p-3';
const fmt = (n: number) => n.toLocaleString('zh-TW');
const num = (s: string) => { const n = Number(s.replace(/,/g, '')); return s.trim() !== '' && Number.isFinite(n) ? n : null; };

export interface MoveOutProps {
  unitId: string; isShop: boolean; today: string; rent: number; cotenantFee: number; deposit: number; rate: number;
  bills: SettlementBill[]; readings: { period: string; reading: number }[]; tenantNames: string; hasLine: boolean;
}

/** 退租押金結算：填退租日、退租度數、扣款，即時顯示明細與應退押金；送出時伺服器會用同一套公式重算。 */
export function MoveOutForm(p: MoveOutProps) {
  const [date, setDate] = useState(p.today);
  const [reading, setReading] = useState('');
  const [penalty, setPenalty] = useState('0');
  const [other, setOther] = useState('');
  const [note, setNote] = useState('');
  const [paid, setPaid] = useState<string | null>(null);     // null＝還沒改，用系統數字
  const [unpaid, setUnpaid] = useState<string | null>(null);
  const last = date ? pickReading(p.readings, date.slice(0, 7)) : null;
  const r = date ? settleMoveOut({
    moveOutDate: date, rent: p.rent, cotenantFee: p.cotenantFee, deposit: p.deposit, isShop: p.isShop, lastReading: last, finalReading: num(reading), rate: p.rate,
    bills: p.bills, penaltyMonths: Number(penalty), otherDeduction: num(other) ?? 0, otherNote: note,
    monthPaidOverride: paid == null ? null : num(paid) ?? 0, unpaidBeforeOverride: unpaid == null ? null : num(unpaid) ?? 0,
  }) : null;
  // 系統原本算出的數字（換退租日時重新帶入）
  const sys = date ? settleMoveOut({ moveOutDate: date, rent: p.rent, cotenantFee: p.cotenantFee, deposit: p.deposit, lastReading: null, finalReading: null, rate: p.rate, bills: p.bills, isShop: true }) : null;
  const mLabel = date ? `${Number(date.slice(5, 7))} 月` : '本月';

  return (
    <form action={settleMoveOutAction} className="grid gap-3 md:grid-cols-3">
      <input type="hidden" name="unit_id" value={p.unitId} />
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">退租日（當天算最後一天）</span>
        <input type="date" name="move_out_date" required max={p.today} value={date} onChange={(e) => { setDate(e.target.value); setPaid(null); setUnpaid(null); }} className={input} /></label>
      {!p.isShop && <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">退租當天電表度數{last != null && `（上期 ${last}）`}</span>
        <input name="final_reading" inputMode="decimal" required value={reading} onChange={(e) => setReading(e.target.value)} className={input} /></label>}
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">違約扣押金（未提前一個月告知等）</span>
        <select name="penalty_months" value={penalty} onChange={(e) => setPenalty(e.target.value)} className={input}>
          <option value="0">不扣</option><option value="1">扣 1 個月租金</option><option value="2">扣 2 個月租金</option>
        </select></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">其他扣款（清潔、損壞等）</span>
        <input name="other_deduction" inputMode="numeric" value={other} onChange={(e) => setOther(e.target.value)} placeholder="0" className={input} /></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">{mLabel}帳單已繳金額（含線下收的）</span>
        <input name="month_paid" inputMode="numeric" value={paid ?? String(sys?.monthPaid ?? 0)} onChange={(e) => setPaid(e.target.value)} className={input} /></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">之前未繳金額{sys?.unpaidPeriods.length ? `（系統記錄：${sys.unpaidPeriods.map((x) => `${Number(x.slice(5))} 月`).join('、')}，線下已收請改 0）` : ''}</span>
        <input name="unpaid_before" inputMode="numeric" value={unpaid ?? String(sys?.unpaidBefore ?? 0)} onChange={(e) => setUnpaid(e.target.value)} className={input} /></label>
      <label className="flex flex-col gap-1 md:col-span-3"><span className="text-sm text-slate-500">其他扣款說明</span>
        <input name="other_note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例：清潔費、紗窗破損" className={input} /></label>

      {r && (
        <div className="rounded-xl bg-orange-50 p-4 md:col-span-3">
          <p className="mb-2 font-bold text-navy-800">押金結算明細</p>
          <table className="w-full text-sm"><tbody>
            {r.lines.map((l, i) => (
              <tr key={i}><td className="py-1 pr-2">{l.label}</td>
                <td className={`whitespace-nowrap text-right ${l.amount < 0 ? 'text-red-700' : ''}`}>{i === 0 ? fmt(l.amount) : `${l.amount < 0 ? '−' : '＋'}${fmt(Math.abs(l.amount))}`}</td></tr>
            ))}
            <tr className="border-t border-orange-200 font-bold">
              <td className="py-2">{r.refund >= 0 ? '應退押金' : '押金不足，租客需補繳'}</td>
              <td className={`text-right text-lg ${r.refund < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{fmt(Math.abs(r.refund))} 元</td></tr>
          </tbody></table>
          {r.warnings.map((w) => <p key={w} className="mt-2 text-sm text-red-700">⚠ {w}</p>)}
        </div>
      )}

      <label className="flex items-center gap-2 md:col-span-3"><input type="checkbox" name="clear_now" defaultChecked className="size-5" />清除手機後四碼並解除 LINE 綁定（取消勾選＝稍後處理）</label>
      <p className="text-sm text-slate-500 md:col-span-3">{p.hasLine ? '確認後會用 LINE 把結算明細傳給租客留存。' : '租客沒有綁定 LINE，結算明細不會自動傳送。'}合約會結案、{p.tenantNames} 改為已退租、房間改為空房。</p>
      <label className="flex items-center gap-2 md:col-span-3"><input type="checkbox" required className="size-5" />我已核對明細，確認退租結算</label>
      <div className="md:col-span-3"><SubmitButton className="rounded-xl bg-red-600 px-5 py-3 font-bold text-white">確認退租結算</SubmitButton></div>
    </form>
  );
}
