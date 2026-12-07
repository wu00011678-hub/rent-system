'use client';
import { useEffect } from 'react';

/** Supabase 重設連結若落在首頁或登入頁（#…type=recovery，或連結過期的 #error_code=…），轉到重設密碼頁並保留憑證。 */
export function RecoveryRedirect() {
  useEffect(() => {
    const h = window.location.hash;
    if (/[#&](type=recovery|access_token=|error_code=|error_description=)/.test(h)) window.location.replace(`/auth/reset${h}`);
  }, []);
  return null;
}
