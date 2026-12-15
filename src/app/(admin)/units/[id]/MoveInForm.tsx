'use client';
import { useState } from 'react';
import { SubmitButton } from '@/app/SubmitButton';
import { moveInBill } from '@/core/tenancy';
import { moveIn } from '../tenancy-actions';

const input = 'rounded-lg border border-slate-300 p-3';
const fmt = (n: number) => n.toLocaleString('zh-TW');
const num = (s: string) => { const n = Number(s.replace(/,/g, '')); return s.trim() !== '' && Number.isFinite(n) ? n : null; };

/** 新租客入住：填完即時顯示入住首期（按日租金＋押金），確認後一次建立租客、合約、入住度數與首期帳單。 */
export function MoveInForm({ unitId, isShop, baseRent }: { unitId: string; isShop: boolean; baseRent: number }) {
  const [start, setStart] = useState('');
  const [rent, setRent] = useState(baseRent ? String(baseRent) : '');
  const [months, setMonths] = useState('2');
  const [deposit, setDeposit] = useState('');
  const r = num(rent), m = num(months) ?? 0, dep = num(deposit);
  const bill = start && r ? moveInBill({ moveInDate: start, rent: r, depositMonths: m, deposit: dep }) : null;

  return (
    <form action={moveIn} className="grid gap-3 md:grid-cols-3">
      <input type="hidden" name="unit_id" value={unitId} />
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">租客姓名</span><input name="name" required className={input} /></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">手機後四碼（可之後再填）</span>
        <input name="phone_last4" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} className={`${input} w-28 text-center tracking-widest`} /></label>
      <label className="flex items-center gap-2 py-3"><input type="checkbox" name="has_subsidy" className="size-5" />租屋補助</label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">入住日（當天算第一天）</span>
        <input type="date" name="start_date" required value={start} onChange={(e) => setStart(e.target.value)} className={input} /></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">合約到期日</span><input type="date" name="end_date" required className={input} /></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">月租金</span>
        <input name="rent" inputMode="numeric" required value={rent} onChange={(e) => setRent(e.target.value)} className={input} /></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">押金幾個月</span>
        <select name="deposit_months" value={months} onChange={(e) => setMonths(e.target.value)} className={input}>
          {['0', '1', '2', '3'].map((v) => <option key={v} value={v}>{v} 個月</option>)}
        </select></label>
      <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">押金金額（空白＝月租 × 月數）</span>
        <input name="deposit" inputMode="numeric" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder={r ? fmt(r * m) : ''} className={input} /></label>
      {!isShop && <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">入住當天電表度數</span>
        <input name="reading" inputMode="decimal" required className={input} /></label>}
      <label className="flex flex-col gap-1 md:col-span-3"><span className="text-sm text-slate-500">合約備註</span><input name="note" className={input} /></label>

      {bill && (
        <div className="rounded-xl bg-orange-50 p-4 md:col-span-3">
          <p className="mb-2 font-bold text-navy-800">入住首期應繳（{Number(bill.period.slice(5))} 月）</p>
          <table className="w-full text-sm"><tbody>
            <tr><td className="py-1">租金 {bill.note}{bill.days < bill.daysInMonth && <span className="text-slate-500">（{fmt(r!)} × {bill.days} ÷ {bill.daysInMonth}）</span>}</td><td className="text-right">{fmt(bill.rent)}</td></tr>
            <tr><td className="py-1">押金</td><td className="text-right">{fmt(bill.deposit)}</td></tr>
            <tr className="border-t border-orange-200 font-bold"><td className="py-1">合計</td><td className="text-right text-lg">{fmt(bill.total)} 元</td></tr>
          </tbody></table>
          <p className="mt-2 text-xs text-slate-500">入住當月沒有電費；下個月帳單起從入住度數開始算電費，租金收整月。</p>
        </div>
      )}
      <div className="md:col-span-3"><SubmitButton className="rounded-xl bg-brand-500 px-5 py-3 font-bold text-white">確認入住，建立首期帳單</SubmitButton></div>
    </form>
  );
}
