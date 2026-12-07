'use client';
import { useEffect, useState } from 'react';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; idToken: string };

/** 初始化 LIFF 並取得 ID Token（伺服器端會再驗證）。 */
export function useLiff(): State {
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    (async () => {
      const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
      if (!liffId) return setState({ status: 'error', message: '系統尚未設定 LIFF ID，請聯絡管理員' });
      try {
        const { default: liff } = await import('@line/liff');
        await liff.init({ liffId });
        if (!liff.isLoggedIn()) { liff.login({ redirectUri: window.location.href }); return; }
        const idToken = liff.getIDToken();
        if (!idToken) return setState({ status: 'error', message: '無法取得 LINE 身分，請關閉後重新開啟' });
        setState({ status: 'ready', idToken });
      } catch (e) {
        setState({ status: 'error', message: `LINE 初始化失敗：${e instanceof Error ? e.message : e}` });
      }
    })();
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
