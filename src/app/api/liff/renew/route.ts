import { parseParty, parseSignature } from '@/core/renewal';
import { BUCKET, MAX_PHONE_ATTEMPTS, contractUrl, finalizeRenewal, type RenewalRow, type SignerRow } from '@/lib/renewal';
import { tenantFromRequest } from '@/lib/tenant-context';

export const maxDuration = 60;
const err = (message: string, status = 400) => Response.json({ error: message }, { status });

/** 找這位租客房間最新一份續約書（等待簽名中，或 60 天內完成的）。 */
async function latest(ctx: Exclude<Awaited<ReturnType<typeof tenantFromRequest>>, Response>) {
  const { data } = await ctx.db.from('lease_renewals').select('*, lease_renewal_signers(*)')
    .eq('unit_id', ctx.unit.id).in('status', ['sent', 'signed']).order('sent_at', { ascending: false }).limit(1).maybeSingle();
  const r = data as (RenewalRow & { lease_renewal_signers: SignerRow[] }) | null;
  if (!r) return null;
  if (r.status === 'signed' && r.completed_at && Date.now() - Date.parse(r.completed_at) > 60 * 86_400_000) return null;
  return r;
}

/** 續約書內容、甲方簽名圖、各承租人簽署狀態。 */
export async function GET(req: Request) {
  const ctx = await tenantFromRequest(req);
  if (ctx instanceof Response) return ctx;
  const r = await latest(ctx);
  if (!r) return Response.json({ renewal: null, place: `${ctx.unit.building.name} ${ctx.unit.room_no}` });
  const me = r.lease_renewal_signers.find((s) => s.tenant_id === ctx.tenant.id);
  const { data: sig } = await ctx.db.storage.from(BUCKET).createSignedUrl(r.landlord_sig_path, 600);
  return Response.json({
    place: `${ctx.unit.building.name} ${ctx.unit.room_no}`,
    renewal: {
      id: r.id, status: r.status, body: r.body, bodySha256: r.body_sha256, reviewUntil: r.review_until, today: ctx.today,
      landlordSig: sig?.signedUrl ?? null,
      signers: r.lease_renewal_signers.map((s) => ({ name: s.name, signed: !!s.signed_at, me: s.tenant_id === ctx.tenant.id })),
      isSigner: !!me, mySignedAt: me?.signed_at ?? null, locked: (me?.failed_attempts ?? 0) >= MAX_PHONE_ATTEMPTS,
      pdfUrl: r.status === 'signed' ? contractUrl(r.access_token) : null,
    },
  });
}

/** 租客簽名：審閱期滿、內容指紋相符、手機後四碼正確、勾選同意、有簽名圖。 */
export async function POST(req: Request) {
  const ctx = await tenantFromRequest(req);
  if (ctx instanceof Response) return ctx;
  const { db, tenant } = ctx;
  let input: { renewalId?: string; bodySha256?: string; phoneLast4?: string; agree?: boolean; signature?: string; party?: Record<string, unknown> };
  try { input = await req.json(); } catch { return err('資料格式錯誤'); }

  const r = await latest(ctx);
  if (!r || r.id !== input.renewalId) return err('找不到這份續約書，請重新開啟連結');
  if (r.status !== 'sent') return err('這份續約書已經簽署完成');
  if (r.body_sha256 !== input.bodySha256) return err('續約書內容已更新，請重新開啟連結後再簽');
  if (ctx.today < r.review_until) return err(`審閱期到 ${r.review_until.slice(5).replace('-', '/')}，當天起才能簽名`);
  const me = r.lease_renewal_signers.find((s) => s.tenant_id === tenant.id);
  if (!me) return err('您不是這份續約書的簽署人，請聯絡管理員');
  if (me.signed_at) return err('您已經簽過了');
  if (me.failed_attempts >= MAX_PHONE_ATTEMPTS) return err('手機後四碼輸入錯誤太多次，已暫停簽名，請聯絡管理員');
  if (input.agree !== true) return err('請勾選確認已看完契約內容並同意簽署');

  const { data: t } = await db.from('tenants').select('phone_last4').eq('id', tenant.id).single();
  if (!t?.phone_last4) return err('系統沒有您的手機後四碼，請聯絡管理員補登後再簽');
  if (String(input.phoneLast4 ?? '').normalize('NFKC').trim() !== t.phone_last4) {
    await db.from('lease_renewal_signers').update({ failed_attempts: me.failed_attempts + 1 }).eq('id', me.id);
    const left = MAX_PHONE_ATTEMPTS - me.failed_attempts - 1;
    return err(left > 0 ? `手機後四碼不正確（還可以試 ${left} 次）` : '手機後四碼輸入錯誤太多次，已暫停簽名，請聯絡管理員');
  }
  const party = parseParty(input.party ?? {}, true);
  if (typeof party === 'string') return err(party);
  const sig = parseSignature(String(input.signature ?? ''));
  if (typeof sig === 'string') return err(sig);

  const path = `${r.id}/tenant-${tenant.id}.png`;
  const up = await db.storage.from(BUCKET).upload(path, sig, { contentType: 'image/png', upsert: true });
  if (up.error) return err('簽名儲存失敗，請稍後再試', 500);
  const { data: saved } = await db.from('lease_renewal_signers').update({
    signed_at: new Date().toISOString(), sig_path: path, ...party,
    line_user_id: (await db.from('tenants').select('line_user_id').eq('id', tenant.id).single()).data?.line_user_id ?? null,
    ip: (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || null,
    user_agent: (req.headers.get('user-agent') ?? '').slice(0, 300) || null,
  }).eq('id', me.id).is('signed_at', null).select('id');
  if (!saved?.length) return err('您已經簽過了');
  await db.from('audit_log').insert({ actor: null, action: 'lease.renewal_tenant_signed', target: r.id, after: { tenant_id: tenant.id, body_sha256: r.body_sha256 } });

  let completed = false;
  try { completed = await finalizeRenewal(db, r.id); }
  catch (e) { console.error('finalize renewal failed', e); /* 簽名已保存；管理員可在後台重新產生 PDF */ }
  return Response.json({ ok: true, completed });
}
