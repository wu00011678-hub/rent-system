import 'server-only';

export type VerifyResult = { ok: true; userId: string } | { ok: false; code: 'A1' | 'A2' | 'A3'; detail?: string };

/** 伺服器端驗證 LIFF ID Token（規格 6：不信任前端傳來的 userId）。 */
export async function verifyLiffIdToken(idToken: string | null): Promise<VerifyResult> {
  const clientId = process.env.LINE_LOGIN_CHANNEL_ID?.trim();
  if (!idToken) return { ok: false, code: 'A1' };
  if (!clientId) return { ok: false, code: 'A2' };
  try {
    const res = await fetch('https://api.line.me/oauth2/v2.1/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id_token: idToken, client_id: clientId }),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => ({}))) as { sub?: string; exp?: number; error_description?: string };
    if (!res.ok) return { ok: false, code: 'A3', detail: data.error_description ?? String(res.status) };
    if (!data.sub || !data.exp || data.exp * 1000 < Date.now()) return { ok: false, code: 'A3', detail: 'expired' };
    return { ok: true, userId: data.sub };
  } catch (e) {
    return { ok: false, code: 'A3', detail: e instanceof Error ? e.message : 'network' };
  }
}
