'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { calcBill } from '@/core/billing';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * 管理員輸入或更正某月的電表度數（例如上線前沒有 11 月資料）。
 * 寫入 meter_readings（已確認）；之後最近一張尚未核對的帳單會用它重算電費。
 */
export async function setReading(form: FormData) {
  const me = await requireAdmin();
  const unitId = String(form.get('unit_id') ?? '');
  const period = String(form.get('period') ?? '');
  const back = String(form.get('back') ?? '/meters');
  const reading = Number(String(form.get('reading') ?? '').replace(/,/g, ''));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || !Number.isFinite(reading) || reading < 0) {
    fail(back, '月份或度數格式不正確');
  }
  const db = await createClient();
  const recalculated = await saveReading(db, unitId, period, reading);
  await audit(createAdminClient(), me.id, 'meter.set', unitId, null, { period, reading, recalculated_bill: recalculated });
  done(back);
}

/** 一次儲存整棟的上期度數：只寫入有填且與現有值不同的房間。 */
export async function setReadings(form: FormData) {
  const me = await requireAdmin();
  const period = String(form.get('period') ?? '');
  const back = String(form.get('back') ?? '/meters');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) fail(back, '月份格式不正確');
  const db = await createClient();
  const changes: { unit_id: string; reading: number }[] = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith('r_')) continue;
    const raw = String(v).replace(/,/g, '').trim();
    if (raw === '') continue;
    const reading = Number(raw);
    const unitId = k.slice(2);
    if (!Number.isFinite(reading) || reading < 0) fail(back, '度數只能填數字');
    if (String(form.get(`o_${unitId}`) ?? '') === String(reading)) continue; // 沒改
    changes.push({ unit_id: unitId, reading });
  }
  for (const c of changes) {
    const recalculated = await saveReading(db, c.unit_id, period, c.reading);
    await audit(createAdminClient(), me.id, 'meter.set', c.unit_id, null, { period, reading: c.reading, recalculated_bill: recalculated });
  }
  done(back, changes.length);
}

type Db = Awaited<ReturnType<typeof createClient>>;

async function saveReading(db: Db, unitId: string, period: string, reading: number): Promise<string | null> {
  const { error } = await db.from('meter_readings').insert({ unit_id: unitId, period, meter_type: 'electric', reading, confirmed: true });
  if (error) throw new Error(error.message);
  // 重算下一張尚未核對的帳單
  const { data: next } = await db.from('bills').select('*').eq('unit_id', unitId).gt('period', period)
    .eq('kind', 'regular').in('status', ['draft', 'issued']).order('period').limit(1).maybeSingle();
  if (next && next.curr_reading != null) {
    const r = calcBill({ rent: next.rent, prevReading: reading, currReading: Number(next.curr_reading), rate: next.rate ?? 5,
      carryOver: next.carry_over, adjustment: next.adjustment, waterFee: next.water_fee });
    await db.from('bills').update({ prev_reading: reading, kwh: r.complete ? r.kwh : null, electricity: r.electricity, total: r.total,
      status: r.complete ? 'issued' : 'draft' }).eq('id', next.id);
  }
  return next?.id ?? null;
}

function fail(back: string, msg: string): never {
  redirect(`${back}${back.includes('?') ? '&' : '?'}err=${encodeURIComponent(msg)}`);
}

function done(back: string, n?: number): never {
  revalidatePath('/meters'); revalidatePath('/bills'); revalidatePath('/');
  redirect(`${back}${back.includes('?') ? '&' : '?'}ok=${n ?? 1}`);
}
