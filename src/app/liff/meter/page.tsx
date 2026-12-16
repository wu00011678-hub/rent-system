'use client';
import { useEffect, useMemo, useState } from 'react';
import { compressImage, useLiff } from '../useLiff';

interface Me {
  name: string; building: string; roomNo: string; isShop: boolean; period: string; prevReading: number | null; rate: number;
  uploadOpen: boolean; late?: boolean; window: { from: number; to: number };
  bill: { rent: number; electricity: number; carry_over: number; adjustment: number; water_fee: number; total: number; status: string; curr_reading: number | null; deposit?: number } | null;
}
interface Result { kwh: number | null; electricity: number; total: number; abnormal: boolean; needsAdmin: boolean; reading: number; prevReading: number | null }

const money = (n: number) => n.toLocaleString('zh-TW');

/** LIFF：上傳電表度數與照片（規格 4.2）。 */
export default function MeterPage() {
  const liff = useLiff();
  const [me, setMe] = useState<Me | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [reading, setReading] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (liff.status !== 'ready') return;
    fetch('/api/liff/me', { headers: { Authorization: `Bearer ${liff.idToken}` } })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (r.ok) setMe(j); else setLoadErr(j.error ?? '載入失敗，請稍後再試');
      })
      .catch(() => setLoadErr('網路連線失敗，請稍後再試'));
  }, [liff]);

  const estimate = useMemo(() => {
    const n = Number(reading);
    if (!me || me.prevReading == null || reading === '' || !Number.isFinite(n) || n < me.prevReading) return null;
    const kwh = n - me.prevReading, fee = Math.round(kwh * me.rate);
    const b = me.bill;
    const rest = b ? b.rent + b.carry_over + b.adjustment + b.water_fee + (b.deposit ?? 0) : null;
    return { kwh, fee, total: rest != null ? rest + fee : null };
  }, [reading, me]);

  function pick(f: File | null) {
    setPhoto(f);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(f ? URL.createObjectURL(f) : '');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (liff.status !== 'ready' || !me) return;
    const n = Number(reading);
    if (!Number.isFinite(n) || reading === '') return setError('請輸入本期度數');
    if (me.prevReading != null && n < me.prevReading) return setError(`本期度數不可小於上期（${me.prevReading}）`);
    if (!photo) return setError('請拍攝電表照片');
    setBusy(true); setError('');
    try {
      const body = new FormData();
      body.set('reading', String(n));
      body.set('photo', new File([await compressImage(photo)], 'meter.jpg', { type: 'image/jpeg' }));
      const r = await fetch('/api/liff/meter', { method: 'POST', headers: { Authorization: `Bearer ${liff.idToken}` }, body });
      const data = await r.json();
      if (!r.ok) setError(data.error ?? '上傳失敗'); else setResult(data);
    } catch { setError('網路連線失敗，請稍後再試'); }
    setBusy(false);
  }

  const shell = (children: React.ReactNode) => <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-navy-50 p-4">{children}</main>;
  if (liff.status === 'error') return shell(<p className="rounded-xl bg-red-50 p-4 text-red-700">{liff.message}</p>);
  if (loadErr) return shell(<p className="rounded-xl bg-orange-50 p-4 text-orange-800">{loadErr}</p>);
  if (!me) return shell(<p className="p-4 text-slate-500">載入中…</p>);
  const month = `${Number(me.period.slice(5))} 月`;

  if (result) return shell(
    <div className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-sm">
      <h1 className="text-xl font-bold text-emerald-700">✓ 上傳完成</h1>
      <p>{me.building} {me.roomNo}・{month}</p>
      {result.kwh != null ? (
        <dl className="grid grid-cols-2 gap-y-2 text-lg">
          <dt className="text-slate-500">用電度數</dt><dd className="text-right">{result.kwh} 度</dd>
          <dt className="text-slate-500">電費</dt><dd className="text-right">{money(result.electricity)} 元</dd>
          <dt className="font-bold">本月應繳</dt><dd className="text-right text-2xl font-bold text-brand-600">{money(result.total)} 元</dd>
        </dl>
      ) : <p className="text-slate-600">已收到度數 {result.reading}。上期度數待管理員確認，確認後傳「帳單」即可查詢金額。</p>}
      {result.abnormal && <p className="rounded-lg bg-orange-50 p-3 text-orange-800">本月用電量明顯高於平常，管理員會再確認。</p>}
      <p className="text-sm text-slate-500">傳「帳單」到聊天室可隨時查詢應繳金額。</p>
    </div>,
  );

  return shell(
    <>
      <header className="rounded-2xl bg-navy-800 p-4 text-white">
        <div className="text-sm text-navy-100">上傳電表度數・{month}</div>
        <div className="text-xl font-bold">{me.building} {me.roomNo}　{me.name}</div>
      </header>
      {me.isShop ? <p className="rounded-xl bg-white p-4">店面沒有電費，水表請於 6、12 月上傳。</p>
        : !me.uploadOpen ? <p className="rounded-xl bg-orange-50 p-4 text-orange-800">開放上傳時間為每月 {me.window.from}～{me.window.to} 日。如需補登請聯絡管理員。</p>
        : (
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl bg-white p-4 shadow-sm">
          {me.late && !me.bill?.curr_reading && <p className="rounded-xl bg-orange-50 p-3 text-orange-800">已超過每月 {me.window.to} 日的上傳期限，請盡快補傳（本月底前）。</p>}
          <div className="flex justify-between text-slate-600"><span>上期度數</span><span className="text-lg font-medium text-slate-900">{me.prevReading ?? '（待管理員確認）'}</span></div>
          <label className="flex flex-col gap-1">
            <span className="font-medium">本期度數</span>
            <input value={reading} onChange={(e) => setReading(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" placeholder="看電表上的數字"
              className="rounded-xl border border-slate-300 p-4 text-center text-3xl tracking-wider" />
          </label>
          {estimate && (
            <div className="rounded-xl bg-navy-50 p-3 text-navy-800">
              用電 {estimate.kwh} 度 × {me.rate} 元 ＝ 電費 <b>{money(estimate.fee)}</b> 元
              {estimate.total != null && <div className="mt-1 text-lg">本月應繳約 <b className="text-brand-600">{money(estimate.total)}</b> 元</div>}
            </div>
          )}
          <label className="flex flex-col gap-2">
            <span className="font-medium">電表照片</span>
            <input type="file" accept="image/*" capture="environment" onChange={(e) => pick(e.target.files?.[0] ?? null)}
              className="rounded-xl border border-dashed border-slate-300 p-4 file:mr-3 file:rounded-lg file:border-0 file:bg-navy-700 file:px-4 file:py-2 file:text-white" />
            {preview && <img src={preview} alt="電表照片預覽" className="max-h-64 rounded-xl object-contain" />}
          </label>
          {error && <p className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
          <button disabled={busy} className="rounded-xl bg-brand-500 p-4 text-lg font-bold text-white disabled:opacity-60">{busy ? '上傳中…' : '送出'}</button>
        </form>
      )}
    </>,
  );
}
