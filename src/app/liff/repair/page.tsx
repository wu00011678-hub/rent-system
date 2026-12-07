'use client';
import { useEffect, useState } from 'react';
import { compressImage, liffFetch, useLiff } from '../useLiff';
import { Header, Notice, Shell, field, primary } from '../ui';

const CATEGORIES = ['水電', '冷氣', '熱水器', '洗衣機', '其他'];
const STATUS: Record<string, string> = { new: '已收到', in_progress: '處理中', done: '已完成' };
interface Data { building: string; roomNo: string; name: string; history: { id: string; category: string; description: string; status: string; urgent: boolean; created_at: string; admin_note: string | null }[] }

/** LIFF：設備報修（規格 4.6）。 */
export default function RepairPage() {
  const liff = useLiff();
  const [d, setD] = useState<Data | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [category, setCategory] = useState('');
  const [desc, setDesc] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (liff.status !== 'ready') return;
    liffFetch<Data>(liff.idToken, '/api/liff/repair').then((r) => (r.ok ? setD(r.data) : setLoadErr(r.status === 401 ? '請先在聊天室傳送綁定文字完成綁定' : r.data.error ?? '載入失敗')));
  }, [liff]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (liff.status !== 'ready') return;
    if (!category) return setError('請選擇類別');
    if (!desc.trim()) return setError('請描述問題');
    setBusy(true); setError('');
    const body = new FormData();
    body.set('category', category); body.set('description', desc); body.set('urgent', urgent ? '1' : '0');
    for (const p of photos) body.append('photos', new File([await compressImage(p)], 'repair.jpg', { type: 'image/jpeg' }));
    const r = await liffFetch(liff.idToken, '/api/liff/repair', { method: 'POST', body });
    setBusy(false);
    if (r.ok) setDone(true); else setError(r.data.error ?? '送出失敗');
  }

  if (liff.status === 'error') return <Shell><Notice tone="error">{liff.message}</Notice></Shell>;
  if (loadErr) return <Shell><Notice tone="warn">{loadErr}</Notice></Shell>;
  if (!d) return <Shell><p className="p-4 text-slate-500">載入中…</p></Shell>;
  if (done) return (
    <Shell>
      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <h1 className="text-xl font-bold text-emerald-700">✓ 已收到報修</h1>
        <p className="mt-2">管理員處理時與完成時，會用 LINE 通知您。{urgent && '已標示為緊急。'}</p>
      </div>
    </Shell>
  );

  return (
    <Shell>
      <Header sub="設備報修" title={`${d.building} ${d.roomNo}　${d.name}`} />
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-2"><span className="font-medium">類別</span>
          <div className="grid grid-cols-3 gap-2">
            {CATEGORIES.map((c) => (
              <button type="button" key={c} onClick={() => setCategory(c)}
                className={`rounded-xl border p-3 ${category === c ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-300'}`}>{c}</button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1"><span className="font-medium">問題描述</span>
          <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={4} className={field} placeholder="例如：冷氣開了不冷、熱水器沒有熱水" /></label>
        <label className="flex flex-col gap-2"><span className="font-medium">照片（選填，最多 3 張）</span>
          <input type="file" accept="image/*" multiple onChange={(e) => setPhotos(Array.from(e.target.files ?? []).slice(0, 3))}
            className="rounded-xl border border-dashed border-slate-300 p-4 file:mr-3 file:rounded-lg file:border-0 file:bg-navy-700 file:px-4 file:py-2 file:text-white" /></label>
        <label className="flex items-center gap-3 rounded-xl bg-red-50 p-3"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="size-6" />
          <span><b className="text-red-700">緊急</b>（漏水、停電、無法使用等，會立即通知管理員）</span></label>
        {error && <Notice tone="error">{error}</Notice>}
        <button disabled={busy} className={primary}>{busy ? '送出中…' : '送出報修'}</button>
      </form>
      {d.history.length > 0 && (
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-bold text-navy-800">報修紀錄</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {d.history.map((h) => (
              <li key={h.id} className="py-2">
                <div className="flex justify-between"><span>{h.created_at.slice(0, 10)}・{h.category}</span><span className="font-medium">{STATUS[h.status] ?? h.status}</span></div>
                <div className="text-slate-500">{h.description}</div>
                {h.admin_note && <div className="text-navy-700">管理員：{h.admin_note}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Shell>
  );
}
