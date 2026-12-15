'use client';
import { useEffect, useState } from 'react';
import { SignaturePad } from '@/app/SignaturePad';
import { liffFetch, useLiff } from '../useLiff';
import { Header, Notice, Shell, field, primary } from '../ui';

interface Renewal {
  id: string; status: 'sent' | 'signed'; body: string; bodySha256: string; reviewUntil: string; today: string;
  landlordSig: string | null; signers: { name: string; signed: boolean; me: boolean }[];
  isSigner: boolean; mySignedAt: string | null; locked: boolean; pdfUrl: string | null;
}
interface Data { place: string; renewal: Renewal | null }

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** LIFF：閱讀並簽署續約書。 */
export default function RenewPage() {
  const liff = useLiff();
  const [d, setD] = useState<Data | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [agree, setAgree] = useState(false);
  const [phone, setPhone] = useState('');
  const [sig, setSig] = useState('');
  const [party, setParty] = useState({ id_number: '', phone: '', address: '', emergency_name: '', emergency_phone: '' });
  const setP = (k: keyof typeof party) => (e: React.ChangeEvent<HTMLInputElement>) => setParty({ ...party, [k]: e.target.value });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<null | { completed: boolean }>(null);

  useEffect(() => {
    if (liff.status !== 'ready') return;
    liffFetch<Data>(liff.idToken, '/api/liff/renew').then((r) => (r.ok ? setD(r.data) : setLoadErr(r.data.error ?? '載入失敗')));
  }, [liff]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (liff.status !== 'ready' || !d?.renewal) return;
    if (!agree) return setError('請勾選確認已看完契約內容');
    if (Object.values(party).some((v) => !v.trim())) return setError('請填寫立契約人資料（身分證號碼、電話、住址、緊急聯絡人）');
    if (!/^\d{4}$/.test(phone.normalize('NFKC'))) return setError('請輸入手機後四碼');
    if (!sig) return setError('請在簽名框內簽名');
    setBusy(true); setError('');
    const r = await liffFetch<{ completed: boolean }>(liff.idToken, '/api/liff/renew', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ renewalId: d.renewal.id, bodySha256: d.renewal.bodySha256, phoneLast4: phone, agree, signature: sig, party }),
    });
    setBusy(false);
    if (r.ok) setDone({ completed: r.data.completed }); else setError(r.data.error ?? '送出失敗');
  }

  if (liff.status === 'error') return <Shell><Notice tone="error">{liff.message}</Notice></Shell>;
  if (loadErr) return <Shell><Notice tone="warn">{loadErr}</Notice></Shell>;
  if (!d) return <Shell><p className="p-4 text-slate-500">載入中…</p></Shell>;
  if (!d.renewal) return <Shell><Header sub="續約" title={d.place} /><Notice>目前沒有需要簽署的續約書。如要續約，請聯絡管理員。</Notice></Shell>;
  if (done) return (
    <Shell>
      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <h1 className="text-xl font-bold text-emerald-700">✓ 簽名完成</h1>
        <p className="mt-2">{done.completed
          ? '雙方都已簽名，續約完成。已簽署的續約書 PDF 會用 LINE 傳給您，請下載保存。'
          : '已收到您的簽名。等同住的其他承租人也簽完後，系統會用 LINE 傳 PDF 給您。'}</p>
      </div>
    </Shell>
  );

  const r = d.renewal;
  const inReview = r.today < r.reviewUntil;
  const others = r.signers.filter((s) => !s.me);

  return (
    <Shell>
      <Header sub="續約契約" title={d.place} />
      {r.status === 'signed' && (
        <div className="rounded-2xl bg-emerald-50 p-4 text-emerald-800">
          <div className="font-bold">✓ 續約已完成，雙方都已簽名</div>
          {r.pdfUrl && <a href={r.pdfUrl} className="mt-2 inline-block rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white">下載續約書 PDF</a>}
        </div>
      )}

      <article className="rounded-2xl bg-white p-4 text-[15px] leading-7 shadow-sm">
        {r.body.split('\n').map((line, i) => {
          if (line.startsWith('# ')) return <h1 key={i} className={`mb-2 text-center text-xl font-bold ${i ? 'mt-8 border-t border-slate-200 pt-6' : ''}`}>{line.slice(2)}</h1>;
          if (line.startsWith('## ')) return <h2 key={i} className="mt-4 font-bold text-navy-800">{line.slice(3)}</h2>;
          if (!line) return <div key={i} className="h-2" />;
          return <p key={i} className={/^(第[一二三四五六七八九十百]+條：|[※＊])/.test(line) ? 'mt-1' : ''}>{line}</p>;
        })}
        <div className="mt-4 flex items-center gap-3 border-t border-slate-100 pt-3">
          <span className="text-sm text-slate-500">甲方簽名</span>
          {r.landlordSig && <img src={r.landlordSig} alt="甲方簽名" className="h-14" />}
        </div>
      </article>

      {r.status === 'sent' && !r.isSigner && <Notice tone="warn">您不在這份續約書的簽署名單中，如有疑問請聯絡管理員。</Notice>}
      {r.status === 'sent' && r.isSigner && r.mySignedAt && (
        <Notice>您已簽名。{others.some((s) => !s.signed) ? `等待 ${others.filter((s) => !s.signed).map((s) => s.name).join('、')} 簽名。` : '系統正在產生 PDF。'}</Notice>
      )}
      {r.status === 'sent' && r.isSigner && !r.mySignedAt && r.locked && <Notice tone="error">手機後四碼輸入錯誤太多次，已暫停簽名，請聯絡管理員。</Notice>}
      {r.status === 'sent' && r.isSigner && !r.mySignedAt && !r.locked && inReview && (
        <Notice tone="warn">依規定有 3 天審閱期，請先詳細閱讀。<b>{md(r.reviewUntil)} 起</b>可以再從同一個連結回來簽名。有問題請直接問管理員。</Notice>
      )}
      {r.status === 'sent' && r.isSigner && !r.mySignedAt && !r.locked && !inReview && (
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold text-navy-800">承租人簽名</h2>
          <p className="text-sm text-slate-500">請填寫立契約人資料（會印在契約簽名欄）</p>
          {([['id_number', '身分證號碼', 'text'], ['phone', '電話', 'tel'], ['address', '住址', 'text'], ['emergency_name', '緊急聯絡人', 'text'], ['emergency_phone', '緊急聯絡人電話', 'tel']] as const).map(([k, label, type]) => (
            <label key={k} className="flex flex-col gap-1"><span className="font-medium">{label}</span>
              <input value={party[k]} onChange={setP(k)} type={type} inputMode={type === 'tel' ? 'tel' : undefined} className={field} /></label>
          ))}
          <label className="flex items-start gap-3 rounded-xl bg-navy-50 p-3"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 size-6 shrink-0" />
            <span>我已詳細看完上方契約全部條文、特約條款及點交附件，<b>確認內容沒有問題</b>，同意以電子方式簽署，電子簽名與親筆簽名有相同效力。</span></label>
          <label className="flex flex-col gap-1"><span className="font-medium">手機號碼後四碼（確認本人）</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="numeric" maxLength={4} className={`${field} w-32 text-center tracking-widest`} /></label>
          <div className="flex flex-col gap-1"><span className="font-medium">簽名</span><SignaturePad onChange={setSig} /></div>
          {error && <Notice tone="error">{error}</Notice>}
          <button disabled={busy} className={primary}>{busy ? '送出中…' : '確認簽名'}</button>
        </form>
      )}
      {r.signers.length > 1 && (
        <section className="rounded-2xl bg-white p-4 text-sm shadow-sm">
          <div className="mb-1 font-medium">承租人簽署狀態</div>
          {r.signers.map((s) => <div key={s.name}>{s.signed ? '✅' : '⏳'} {s.name}{s.me && '（您）'}</div>)}
        </section>
      )}
    </Shell>
  );
}
