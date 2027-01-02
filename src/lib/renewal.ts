import 'server-only';
import { unitCotenantFee } from '@/lib/cotenant';
import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { taipeiToday } from '@/core/dates';
import { siteUrl, boundAdmins } from './digest';
import { push } from './line/client';
import { buildRenewalPdf, type PdfSigner } from './renewal-pdf';

export const BUCKET = 'contracts';
export const MAX_PHONE_ATTEMPTS = 5;

export const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
export const newToken = () => randomBytes(24).toString('base64url');
export const contractUrl = (token: string) => `${siteUrl()}/api/contract/${token}`;
export const signUrl = () => {
  const id = process.env.NEXT_PUBLIC_LIFF_ID;
  return id ? `https://liff.line.me/${id}/renew` : `${siteUrl()}/liff/renew`;
};

/** 台北時間「115/12/18 10:20:00」 */
export function taipeiStamp(iso: string | Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${Number(p.year) - 1911}/${p.month}/${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

export interface RenewalRow {
  id: string; unit_id: string; old_lease_id: string | null; new_lease_id: string | null;
  start_date: string; end_date: string; rent: number; deposit: number | null; extra_terms: string | null;
  landlord_name: string; body: string; body_sha256: string; landlord_sig_path: string; landlord_signed_at: string;
  review_until: string; status: 'sent' | 'signed' | 'cancelled'; sent_at: string; completed_at: string | null;
  pdf_path: string | null; pdf_sha256: string | null; access_token: string;
  landlord_info?: PartyInfo | null;
}
export interface SignerRow {
  id: string; renewal_id: string; tenant_id: string; name: string; signed_at: string | null; sig_path: string | null;
  line_user_id: string | null; ip: string | null; user_agent: string | null; failed_attempts: number;
  id_number?: string | null; phone?: string | null; address?: string | null; emergency_name?: string | null; emergency_phone?: string | null;
}
export interface PartyInfo { id_number?: string | null; phone?: string | null; address?: string | null }

/** 立契約人資料（照紙本欄位）。 */
export function partyDetails(p: PartyInfo & { emergency_name?: string | null; emergency_phone?: string | null }, withEmergency: boolean): string[] {
  const out = [`身分證號碼：${p.id_number ?? ''}`, `電話：${p.phone ?? ''}`, `住址：${p.address ?? ''}`];
  if (withEmergency) out.push(`緊急聯絡人：${p.emergency_name ?? ''}　電話：${p.emergency_phone ?? ''}`);
  return out;
}

async function download(db: SupabaseClient, path: string): Promise<Uint8Array> {
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`讀取簽名檔失敗：${path}`);
  return new Uint8Array(await data.arrayBuffer());
}

/** 推播文字給租客（只發給已綁定、未封鎖者）；失敗只記錄。 */
async function pushText(to: string, text: string) {
  try {
    const r = await push(to, [{ type: 'text', text }]);
    if (!r.ok) console.error('renewal push failed', r.status, r.error);
    return r.ok;
  } catch (e) { console.error('renewal push failed', e); return false; }
}

/** 通知租客：續約書已送出（有審閱期時註明可簽日）。回傳成功推播的人數。 */
export async function notifySigners(db: SupabaseClient, renewal: Pick<RenewalRow, 'id' | 'unit_id' | 'review_until'>, place: string, onlyUnsigned = true) {
  const { data: signers } = await db.from('lease_renewal_signers').select('tenant_id, signed_at').eq('renewal_id', renewal.id);
  const ids = (signers ?? []).filter((s) => !onlyUnsigned || !s.signed_at).map((s) => s.tenant_id);
  if (!ids.length) return 0;
  const { data: tenants } = await db.from('tenants').select('id, line_user_id, line_status').in('id', ids).eq('is_active', true);
  const until = renewal.review_until;
  const text = [
    `【${place}】續約書已送達`,
    '請點下方連結閱讀續約書內容。',
    until > taipeiToday()
      ? `有 3 天審閱期，${Number(until.slice(5, 7))}/${Number(until.slice(8, 10))} 起可以在同一個連結簽名。`
      : '請詳細看完全部內容，確認沒有問題後在同一頁簽名。',
    '',
    signUrl(),
  ].join('\n');
  let sent = 0;
  for (const t of tenants ?? []) if (t.line_user_id && t.line_status !== 'blocked' && await pushText(t.line_user_id, text)) sent++;
  return sent;
}

/**
 * 全員簽完 → 產生 PDF、存檔、建立新合約、LINE 通知雙方。
 * 可重複呼叫：只有一次能把狀態從 sent 改成 signed。回傳是否由這次完成。
 */
export async function finalizeRenewal(db: SupabaseClient, renewalId: string): Promise<boolean> {
  const { data: r } = await db.from('lease_renewals').select('*').eq('id', renewalId).single<RenewalRow>();
  if (!r || r.status !== 'sent') return false;
  const { data: signerRows } = await db.from('lease_renewal_signers').select('*').eq('renewal_id', r.id).order('name');
  const signers = (signerRows ?? []) as SignerRow[];
  if (!signers.length || signers.some((s) => !s.signed_at || !s.sig_path)) return false;

  const pdfSigners: PdfSigner[] = [
    { role: '出租人（甲方）', name: r.landlord_name, signedAt: taipeiStamp(r.landlord_signed_at), signature: await download(db, r.landlord_sig_path), evidence: ['以後台管理員帳號登入後簽署，並由系統送出續約書'], details: partyDetails(r.landlord_info ?? {}, false) },
  ];
  // 契約上的乙方（第一位承租人）排前面，其餘為丙方
  const yi = /承租人：(.*)（以下簡稱乙方）/.exec(r.body)?.[1];
  signers.sort((a, b) => Number(b.name === yi) - Number(a.name === yi));
  for (const s of signers) {
    pdfSigners.push({
      role: s.name === yi || !yi ? '承租人（乙方）' : '同住人（丙方）', name: s.name, signedAt: taipeiStamp(s.signed_at!), signature: await download(db, s.sig_path!),
      details: partyDetails(s, true),
      evidence: [
        `以已綁定本房之 LINE 帳號開啟（帳號末 6 碼 ${s.line_user_id?.slice(-6) ?? '—'}）`,
        '手機後四碼驗證通過、勾選同意電子簽署',
        `IP ${s.ip ?? '—'}`,
        `裝置 ${(s.user_agent ?? '—').slice(0, 160)}`,
      ],
    });
  }
  const now = new Date();
  const ymd = taipeiToday(now);
  const signedDate = `中華民國${Number(ymd.slice(0, 4)) - 1911}年${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;
  const pdf = await buildRenewalPdf({ renewalId: r.id, body: r.body, bodySha256: r.body_sha256, signers: pdfSigners, generatedAt: taipeiStamp(now), signedDate });
  const pdfPath = `${r.id}/contract.pdf`;
  const up = await db.storage.from(BUCKET).upload(pdfPath, pdf, { contentType: 'application/pdf', upsert: true });
  if (up.error) throw new Error(`PDF 存檔失敗：${up.error.message}`);
  const pdfSha = sha256(pdf);

  const { data: won } = await db.from('lease_renewals')
    .update({ status: 'signed', completed_at: now.toISOString(), pdf_path: pdfPath, pdf_sha256: pdfSha })
    .eq('id', r.id).eq('status', 'sent').select('id');
  if (!won?.length) return false; // 另一個請求已完成

  // 新合約：開始日已到 → 立即生效；否則先標為 upcoming，開始日由每日排程轉為生效
  const today = taipeiToday();
  const startsNow = r.start_date <= today;
  const leaseRow = {
    unit_id: r.unit_id, start_date: r.start_date, end_date: r.end_date, rent: r.rent, deposit: r.deposit,
    status: startsNow ? 'active' : 'upcoming', note: `線上續約（文件 ${r.id.slice(0, 8)}）`,
  };
  if (startsNow) await db.from('leases').update({ status: 'ended' }).eq('unit_id', r.unit_id).eq('status', 'active');
  const { data: lease, error } = await db.from('leases').insert(leaseRow).select('id').single();
  if (error) console.error('renewal lease insert failed', error.message);
  if (lease) await db.from('lease_renewals').update({ new_lease_id: lease.id }).eq('id', r.id);
  if (startsNow) await db.from('units').update({ base_rent: r.rent, status: 'occupied' }).eq('id', r.unit_id);
  if (r.old_lease_id) await db.from('leases').update({ renewal_status: 'renewing' }).eq('id', r.old_lease_id);
  await db.from('audit_log').insert({ actor: null, action: 'lease.renewal_signed', target: r.id, after: { new_lease_id: lease?.id ?? null, pdf_sha256: pdfSha, starts_now: startsNow } });

  // 通知：租客與管理員都收到下載連結
  const { data: unit } = await db.from('units').select('room_no, buildings(name)').eq('id', r.unit_id).single();
  const place = unit ? `${(unit.buildings as unknown as { name: string }).name} ${unit.room_no}` : '';
  const link = contractUrl(r.access_token);
  const period = `${r.start_date.replaceAll('-', '/')}～${r.end_date.replaceAll('-', '/')}`;
  const fee = await unitCotenantFee(db, r.unit_id);
  const rentText = `${(r.rent + fee).toLocaleString('zh-TW')} 元${fee ? `（含共同承租人加價 ${fee.toLocaleString('zh-TW')} 元）` : ''}`;
  const tenantText = `【${place}】續約完成 ✅\n各方都已簽名。\n租期：${period}\n月租金：${rentText}\n\n續約書 PDF（請下載保存）：\n${link}`;
  const { data: tenants } = await db.from('tenants').select('line_user_id, line_status').in('id', signers.map((s) => s.tenant_id));
  for (const t of tenants ?? []) if (t.line_user_id && t.line_status !== 'blocked') await pushText(t.line_user_id, tenantText);
  for (const a of await boundAdmins(db)) await pushText(a.line_user_id, `【續約完成】${place}\n${signers.map((s) => s.name).join('、')} 已簽名。\n租期：${period}，月租 ${rentText}\n\nPDF：${link}`);
  return true;
}

/** 每日排程：開始日已到的 upcoming 合約轉為生效（舊合約標為結束、房間租金同步）。 */
export async function activateUpcomingLeases(db: SupabaseClient, today: string, dry = false) {
  const { data: due } = await db.from('leases').select('id, unit_id, rent').eq('status', 'upcoming').lte('start_date', today);
  if (dry || !due?.length) return due?.length ?? 0;
  for (const l of due) {
    await db.from('leases').update({ status: 'ended' }).eq('unit_id', l.unit_id).eq('status', 'active');
    await db.from('leases').update({ status: 'active' }).eq('id', l.id);
    await db.from('units').update({ base_rent: l.rent }).eq('id', l.unit_id);
    await db.from('audit_log').insert({ actor: null, action: 'lease.activate', target: l.id, after: { unit_id: l.unit_id, rent: l.rent } });
  }
  return due.length;
}
