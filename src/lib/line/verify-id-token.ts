import 'server-only';

/** 伺服器端驗證 LIFF ID Token（規格 6：不信任前端傳來的 userId）。回傳 LINE userId。 */
export async function verifyLiffIdToken(idToken: string | null): Promise<string | null> {
  const clientId = process.env.LINE_LOGIN_CHANNEL_ID;
  if (!idToken || !clientId) return null;
  const res = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: idToken, client_id: clientId }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { sub?: string; exp?: number };
  if (!data.sub || !data.exp || data.exp * 1000 < Date.now()) return null;
  return data.sub;
}
