import { calcBill, isAbnormalUsage } from '@/core/billing';
import { unitCotenantFee } from '@/lib/cotenant';
import { dayOfMonth } from '@/core/dates';
import { getSetting, tenantFromRequest } from '@/lib/tenant-context';
import { usablePreviousReading } from '@/lib/meter';

export const maxDuration = 30;
const MAX_BYTES = 5 * 1024 * 1024;
const err = (message: string, status = 400) => Response.json({ error: message }, { status });

/**
 * 上傳電表度數與照片（規格 4.2、4.3）。
 * 驗證：本期 ≥ 上期、照片必填 ≤5MB、上傳期間；同月重複上傳以最新一筆為準並保留紀錄。
 * 成功後更新當月帳單（draft → issued），回傳用電度數、電費、應繳總額。
 */
export async function POST(req: Request) {
  const ctx = await tenantFromRequest(req);
  if (ctx instanceof Response) return ctx;
  const { db, unit, period, today, tenant } = ctx;
  if (unit.type === 'shop') return err('店面沒有電費，水表請於 6、12 月上傳');

  const window = await getSetting<{ from: number; to: number }>(db, 'upload_window', { from: 1, to: 9 });
  const d = dayOfMonth(today);
  // 每月 from～to 日上傳；過了 to 日仍可補傳到月底（後台標示「逾期」），跨月就只能由管理員補登
  if (d < window.from) return err(`電表度數開放上傳時間為每月 ${window.from}～${window.to} 日`);

  const form = await req.formData();
  const reading = Number(String(form.get('reading') ?? '').replace(/,/g, ''));
  if (!Number.isFinite(reading) || reading < 0) return err('請輸入正確的本期度數');
  const photo = form.get('photo');
  if (!(photo instanceof File) || photo.size === 0) return err('請拍攝或選擇電表照片');
  if (photo.size > MAX_BYTES) return err('照片超過 5MB，請重新拍攝');
  if (!photo.type.startsWith('image/')) return err('只接受照片檔');

  const { usable: prev, latest } = await usablePreviousReading(db, unit.id, period);
  // 只有較早月份的度數時仍可擋明顯錯誤（本期小於更早的度數）
  if (latest && reading < latest.reading) return err(`本期度數（${reading}）不可小於上次紀錄（${latest.reading}），請確認後再送出`);
  if (prev != null && reading < prev) return err(`本期度數（${reading}）不可小於上期度數（${prev}），請確認後再送出`);

  const { data: bill } = await db.from('bills').select('*').eq('unit_id', unit.id).eq('period', period).neq('kind', 'final').maybeSingle();
  if (bill?.kind === 'move_in') return err('入住當月不用上傳電表，入住時已記錄度數，下個月 1～9 日再上傳即可');
  if (bill && !['draft', 'issued'].includes(bill.status)) return err('本月帳單已在核對或已繳清，如需修改度數請聯絡管理員');

  // 照片存私有 bucket
  const ext = photo.type === 'image/png' ? 'png' : photo.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${unit.id}/${period}/${Date.now()}.${ext}`;
  const up = await db.storage.from('meter-photos').upload(path, photo, { contentType: photo.type, upsert: false });
  if (up.error) { console.error('photo upload', up.error); return err('照片上傳失敗，請稍後再試', 500); }

  // 用電異常：與過去帳單平均比較
  const { data: hist } = await db.from('bills').select('kwh').eq('unit_id', unit.id).lt('period', period).not('kwh', 'is', null).order('period', { ascending: false }).limit(6);
  const kwhNow = prev != null ? reading - prev : null;
  const abnormal = kwhNow != null && isAbnormalUsage(kwhNow, (hist ?? []).map((h) => Number(h.kwh)));

  const ins = await db.from('meter_readings').insert({
    unit_id: unit.id, period, meter_type: 'electric', reading, photo_path: path, submitted_by: tenant.id, flag: abnormal ? 'abnormal' : 'normal',
  });
  if (ins.error) return err('儲存失敗，請稍後再試', 500);

  // 更新或建立當月帳單
  const rate = await getSetting<number>(db, 'electric_rate', 5);
  let base = bill;
  if (!base) {
    const { data: lease } = await db.from('leases').select('rent').eq('unit_id', unit.id).eq('status', 'active').order('end_date', { ascending: false }).limit(1).maybeSingle();
    const created = await db.from('bills').insert({ unit_id: unit.id, period, rent: (lease?.rent ?? unit.base_rent) + await unitCotenantFee(db, unit.id), status: 'draft' }).select('*').single();
    if (created.error) return err('建立帳單失敗，請聯絡管理員', 500);
    base = created.data;
  }
  const r = calcBill({ rent: base.rent, prevReading: prev, currReading: reading, rate, carryOver: base.carry_over, adjustment: base.adjustment, waterFee: base.water_fee, deposit: base.deposit ?? 0 });
  const upd = await db.from('bills').update({
    prev_reading: prev, curr_reading: reading, kwh: r.complete ? r.kwh : null, rate,
    electricity: r.electricity, total: r.total, status: r.complete ? 'issued' : 'draft',
  }).eq('id', base.id);
  if (upd.error) return err('更新帳單失敗，請聯絡管理員', 500);

  return Response.json({
    ok: true, prevReading: prev, reading, kwh: r.complete ? r.kwh : null, electricity: r.electricity, total: r.total,
    abnormal, needsAdmin: prev == null,
  });
}
