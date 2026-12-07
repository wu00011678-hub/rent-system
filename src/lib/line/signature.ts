import { createHmac, timingSafeEqual } from 'node:crypto';

/** 驗證 LINE webhook 的 X-Line-Signature（HMAC-SHA256、Base64，以 channel secret 為金鑰）。 */
export function verifyLineSignature(rawBody: string, signature: string | null, channelSecret: string): boolean {
  if (!signature || !channelSecret) return false;
  const expected = createHmac('sha256', channelSecret).update(rawBody, 'utf8').digest();
  let given: Buffer;
  try { given = Buffer.from(signature, 'base64'); } catch { return false; }
  return given.length === expected.length && timingSafeEqual(given, expected);
}
