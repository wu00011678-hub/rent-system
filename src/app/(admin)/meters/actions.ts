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
    redirect(`${back}${back.includes('?') ? '&' : '?'}err=${encodeURIComponent('月份或度數格式不正確')}`);
  }
  const db = await createClient();
  const { error } = await db.from('meter_readings').insert({ unit_id: unitId, period, meter_type: 'electric', reading, confirmed: true });
  if (error) throw new Error(error.message);

  // 重算下一張尚未核對的帳單
  const { data: next } = await db.from('bills').select('*').eq('unit_id', unitId).gt('period', period)
    .in('status', ['draft', 'issued']).order('period').limit(1).maybeSingle();
  if (next && next.curr_reading != null) {
    const r = calcBill({ rent: next.rent, prevReading: reading, currReading: Number(next.curr_reading), rate: next.rate ?? 5,
      carryOver: next.carry_over, adjustment: next.adjustment, waterFee: next.water_fee });
    await db.from('bills').update({ prev_reading: reading, kwh: r.complete ? r.kwh : null, electricity: r.electricity, total: r.total,
      status: r.complete ? 'issued' : 'draft' }).eq('id', next.id);
  }
  await audit(createAdminClient(), me.id, 'meter.set', unitId, null, { period, reading, recalculated_bill: next?.id ?? null });
  revalidatePath('/meters'); revalidatePath('/bills'); revalidatePath('/');
  redirect(`${back}${back.includes('?') ? '&' : '?'}ok=1`);
}
