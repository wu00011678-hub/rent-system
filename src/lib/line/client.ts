import 'server-only';

const API = 'https://api.line.me/v2/bot';
export type LineMessage = { type: 'text'; text: string } | Record<string, unknown>;

function token() {
  const t = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!t) throw new Error('缺少 LINE_CHANNEL_ACCESS_TOKEN');
  return t;
}

async function call(path: string, body: unknown, retries = 0): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok || attempt >= retries || (res.status >= 400 && res.status < 500 && res.status !== 429)) return res;
    await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
  }
}

/** 回覆訊息：不計入推播額度。 */
export async function reply(replyToken: string, messages: LineMessage[]) {
  const res = await call('/message/reply', { replyToken, messages });
  if (!res.ok) console.error('LINE reply failed', res.status, await res.text());
  return res.ok;
}

/** 主動推播：計入額度；失敗最多重試 3 次（規格 4.4）。 */
export async function push(to: string, messages: LineMessage[]) {
  const res = await call('/message/push', { to, messages }, 3);
  return { ok: res.ok, status: res.status, error: res.ok ? null : await res.text() };
}
