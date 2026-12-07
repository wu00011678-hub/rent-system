'use client';
import { useEffect } from 'react';

/** Supabase 重設連結若落在首頁或登入頁（#…type=recovery），轉到重設密碼頁並保留憑證。 */
export function RecoveryRedirect() {
  useEffect(() => {
    const h = window.location.hash;
    if (/[#&]type=recovery/.test(h) || /[#&]access_token=/.test(h)) window.location.replace(`/auth/reset${h}`);
  }, []);
  return null;
}
