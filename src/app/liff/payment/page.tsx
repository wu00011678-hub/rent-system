'use client';
import { useEffect, useState } from 'react';
import { compressImage, liffFetch, useLiff } from '../useLiff';
import { BankCard, Header, Notice, Shell, field, primary } from '../ui';

interface Data {
  building: string; roomNo: string; name: string;
  bank: { bank_name: string | null; bank_code: string | null; bank_account: string | null; bank_account_holder: string | null };
  bill: { id: string; period: string; total: number; paid_amount: number; status: string } | null;
  today: string; minDate: string;
}
const money = (n: number) => n.toLocaleString('zh-TW');

/** LIFF：上傳匯款證明（規格 4.2、4.10）。 */
export default function PaymentPage() {
  const liff = useLiff();
  const [d, setD] = useState<Data | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState('');
  const [last5, setLast5] = useState('');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<number | null>(null);

  useEffect(() => {
    if (liff.status !== 'ready') return;
    liffFetch<Data>(liff.idToken, '/api/liff/payment').then((r) => {
      if (!r.ok) return setLoadErr(r.data.error ?? '載入失敗');
      setD(r.data); setPaidOn(r.data.today);
      if (r.data.bill) setAmount(String(r.data.bill.total - r.data.bill.paid_amount));
    });
  }, [liff]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (liff.status !== 'ready' || !d?.bill) return;
    if (!photo && !text.trim()) return setError('請上傳轉帳截圖，或貼上網銀轉帳文字');
    setBusy(true); setError('');
    const body = new FormData();
    body.set('bill_id', d.bill.id); body.set('amount', amount); body.set('paid_on', paidOn); body.set('last5', last5); body.set('proof_text', text);
    if (photo) body.set('photo', new File([await compressImage(photo)], 'proof.jpg', { type: 'image/jpeg' }));
    const r = await liffFetch<{ amount: number }>(liff.idToken, '/api/liff/payment', { method: 'POST', body });
    setBusy(false);
    if (r.ok) setDone(r.data.amount); else setError(r.data.error ?? '上傳失敗');
  }

  if (liff.status === 'error') return <Shell><Notice tone="error">{liff.message}</Notice></Shell>;
  if (loadErr) return <Shell><Notice tone="warn">{loadErr}</Notice></Shell>;
  if (!d) return <Shell><p className="p-4 text-slate-500">載入中…</p></Shell>;
  if (done != null) return (
    <Shell>
      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <h1 className="text-xl font-bold text-emerald-700">✓ 已收到匯款回報</h1>
        <p className="mt-2">金額 {money(done)} 元。管理員核對後，帳單會改為「已收款」。</p>
      </div>
    </Shell>
  );

  const month = d.bill ? `${Number(d.bill.period.slice(5))} 月` : '';
  return (
    <Shell>
      <Header sub="上傳匯款證明" title={`${d.building} ${d.roomNo}　${d.name}`} />
      <BankCard bank={d.bank} />
      {!d.bill ? <Notice>目前沒有需要繳費的帳單。</Notice> : d.bill.status === 'paid' ? <Notice>{month}帳單已繳清，謝謝！</Notice> : (
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex justify-between"><span className="text-slate-500">{month}應繳</span><span className="text-xl font-bold text-brand-600">{money(d.bill.total)} 元</span></div>
          {d.bill.status === 'submitted' && <Notice tone="warn">您已回報過一次，若是補匯或更正可再上傳。</Notice>}
          <label className="flex flex-col gap-1"><span className="font-medium">匯款金額</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className={field} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">匯款日期</span>
            <input type="date" value={paidOn} min={d.minDate} max={d.today} required onChange={(e) => setPaidOn(e.target.value)} className={field} />
            <span className="text-sm text-slate-500">不是今天匯的，請改成實際匯款那天</span></label>
          <label className="flex flex-col gap-1"><span className="font-medium">匯款帳號後五碼（選填）</span>
            <input value={last5} onChange={(e) => setLast5(e.target.value.replace(/\D/g, '').slice(0, 5))} inputMode="numeric" className={field} /></label>
          <label className="flex flex-col gap-2"><span className="font-medium">轉帳截圖</span>
            <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
              className="rounded-xl border border-dashed border-slate-300 p-4 file:mr-3 file:rounded-lg file:border-0 file:bg-navy-700 file:px-4 file:py-2 file:text-white" /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">或貼上網銀轉帳文字</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={field} placeholder="截圖和文字擇一即可" /></label>
          {error && <Notice tone="error">{error}</Notice>}
          <button disabled={busy} className={primary}>{busy ? '上傳中…' : '送出'}</button>
        </form>
      )}
    </Shell>
  );
}
