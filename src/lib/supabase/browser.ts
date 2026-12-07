'use client';
import { createBrowserClient } from '@supabase/ssr';

/** 瀏覽器端 client：網址中的登入憑證由頁面自行處理（不自動偵測）。 */
export function createClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { detectSessionInUrl: false },
  });
}
