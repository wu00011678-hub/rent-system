'use client';
import { useEffect, useState } from 'react';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; idToken: string };

let initPromise: Promise<string | null> | null = null;

/** liff.init 每次載入只做一次（頁面間切換共用）。回傳 ID Token；需要登入時回傳 null 並導向登入。 */
function initOnce(liffId: string): Promise<string | null> {
  initPromise ??= (async () => {
    const { default: liff } = await import('@line/liff');
    await liff.init({ liffId });
    if (!liff.isLoggedIn()) { liff.login({ redirectUri: window.location.href }); return null; }
    const t = liff.getIDToken();
    if (!t) throw new Error('無法取得 LINE 身分，請關閉後重新開啟');
    return t;
  })();
  return initPromise;
}

/** 初始化 LIFF 並取得 ID Token（伺服器端會再驗證）。 */
export function useLiff(): State {
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
    if (!liffId) { setState({ status: 'error', message: '系統尚未設定 LIFF ID，請聯絡管理員' }); return; }
    initOnce(liffId).then(
      (idToken) => { if (idToken) setState({ status: 'ready', idToken }); /* null＝導向 LINE 登入中 */ },
      (e) => { initPromise = null; setState({ status: 'error', message: `LINE 初始化失敗：${e instanceof Error ? e.message : e}` }); },
    );
  }, []);
  return state;
}

/** 照片壓縮：長邊 1600px、JPEG（規格 4.2）。瀏覽器無法解碼時（例如部分 HEIC）回傳原檔。 */
export async function compressImage(file: File, maxEdge = 1600, quality = 0.8): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
    return blob ?? file;
  } catch {
    return file;
  }
}

/** 帶 ID Token 呼叫 LIFF API，回傳 { ok, data }。 */
export async function liffFetch<T>(idToken: string, url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  try {
    const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${idToken}` } });
    return { ok: r.ok, status: r.status, data: await r.json() };
  } catch {
    return { ok: false, status: 0, data: { error: '網路連線失敗，請稍後再試' } as T & { error?: string } };
  }
}
