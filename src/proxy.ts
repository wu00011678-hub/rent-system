import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/** 更新 Supabase 登入 session，未登入者導向 /login。LINE webhook、LIFF、排程 API 不經過這裡。 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of list) response.cookies.set(name, value, options);
        },
      },
    },
  );
  const { pathname, searchParams } = request.nextUrl;
  // Supabase 重設密碼連結若導回首頁（?code= 或 ?token_hash=），轉到重設密碼頁
  if (pathname === '/' && (searchParams.has('code') || searchParams.has('token_hash'))) {
    const url = request.nextUrl.clone();
    url.pathname = '/auth/reset';
    return NextResponse.redirect(url);
  }
  // getClaims：可在本機驗證 JWT（非對稱金鑰），必要時才更新 session
  const { data: claims } = await supabase.auth.getClaims();
  const user = claims?.claims?.sub;
  if (!user && !pathname.startsWith('/login') && !pathname.startsWith('/auth/')) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icon|api/line|api/liff|api/cron|api/contract|liff).*)'],
};
