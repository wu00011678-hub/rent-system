'use client';
import { useState } from 'react';
import { zip } from 'fflate';

/** 下載某月全部電表照片與匯款證明（zip）：先取得清單，再由瀏覽器逐張下載後打包。 */
export function PhotosZipButton({ period, label, building, small }: { period: string; label: string; building?: { id: string; name: string }; small?: boolean }) {
  const scope = building ? `${building.name}${label}` : label;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  async function run() {
    setMsg(''); setBusy('準備中…');
    try {
      const res = await fetch(`/api/export/photos?period=${period}${building ? `&building=${building.id}` : ''}`, { cache: 'no-store' });
      const body = await res.json() as { files?: { name: string; url: string }[]; error?: string };
      if (!res.ok || !body.files) throw new Error(body.error ?? '取得清單失敗');
      if (!body.files.length) { setMsg(`${scope}還沒有任何照片。`); return; }
      const entries: Record<string, [Uint8Array, { level: 0 }]> = {};
      let failed = 0;
      for (const [i, f] of body.files.entries()) {
        setBusy(`下載中 ${i + 1}/${body.files.length}`);
        try {
          const r = await fetch(f.url);
          if (!r.ok) throw new Error(String(r.status));
          entries[f.name] = [new Uint8Array(await r.arrayBuffer()), { level: 0 }]; // 照片已壓縮，不再壓
        } catch { failed++; }
      }
      setBusy('打包中…');
      const data = await new Promise<Uint8Array>((ok, ng) => zip(entries, (e, d) => (e ? ng(e) : ok(d))));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/zip' }));
      a.download = `${scope}照片.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      setMsg(`已下載 ${Object.keys(entries).length} 張${failed ? `，${failed} 張下載失敗，請再試一次` : ''}。`);
    } catch (e) {
      setMsg(`下載失敗：${e instanceof Error ? e.message : e}`);
    } finally { setBusy(''); }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" onClick={run} disabled={!!busy} className={small ? 'rounded-lg border border-brand-500 bg-white px-3 py-1 text-sm text-brand-600 disabled:opacity-60' : 'rounded-xl border border-brand-500 bg-white px-4 py-2 font-bold text-brand-600 disabled:opacity-60'}>
        {busy || (building ? '下載這棟照片' : `下載${label}全部照片`)}
      </button>
      {msg && <span className="text-sm text-slate-600">{msg}</span>}
    </div>
  );
}
