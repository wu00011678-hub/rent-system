import { tenantFromRequest, getSetting } from '@/lib/tenant-context';
import { usablePreviousReading } from '@/lib/meter';
import { dayOfMonth } from '@/core/dates';

/** LIFF 首頁資料：房號、姓名、上期度數、本月帳單、上傳期間。 */
export async function GET(req: Request) {
  const ctx = await tenantFromRequest(req);
  if (ctx instanceof Response) return ctx;
  const { db, unit, period, today } = ctx;
  const [prev, rate, window, { data: bill }] = await Promise.all([
    usablePreviousReading(db, unit.id, period).then((r) => r.usable),
    getSetting<number>(db, 'electric_rate', 5),
    getSetting<{ from: number; to: number }>(db, 'upload_window', { from: 1, to: 9 }),
    db.from('bills').select('rent, electricity, carry_over, adjustment, water_fee, total, status, curr_reading, kind, deposit, prorate_note').eq('unit_id', unit.id).eq('period', period).neq('kind', 'final').maybeSingle(),
  ]);
  const d = dayOfMonth(today);
  return Response.json({
    name: ctx.tenant.name, building: unit.building.name, roomNo: unit.room_no, isShop: unit.type === 'shop',
    period, prevReading: prev, rate, bill, uploadOpen: d >= window.from, late: d > window.to, window,
  });
}
