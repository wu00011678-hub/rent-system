import { requireAdmin } from '@/lib/auth';
import { activeLease, compareRoom, getBills, getBuildings, getUnits } from '@/lib/data';
import { buildMonthlyWorkbook, type ExportSheet } from '@/lib/export';
import { isPeriod, rocDate, rocPeriod } from '@/lib/format';

export async function GET(req: Request) {
  await requireAdmin();
  const period = new URL(req.url).searchParams.get('period') ?? '';
  if (!isPeriod(period)) return new Response('月份格式為 YYYY-MM', { status: 400 });
  const [buildings, units, bills] = await Promise.all([getBuildings(), getUnits(), getBills(period)]);
  const billByUnit = new Map(bills.map((b) => [b.unit_id, b]));

  const sheets: ExportSheet[] = buildings.map((b) => ({
    building: b.name,
    rows: units.filter((u) => u.building_id === b.id).sort((x, y) => compareRoom(x.room_no, y.room_no)).map((u) => {
      const bill = billByUnit.get(u.id), lease = activeLease(u.leases);
      const active = u.tenants.filter((t) => t.is_active);
      const label = `${u.room_no === '店面' ? '' : u.room_no}${active.map((t) => t.name).join('/')}${active.some((t) => t.is_manager_resident) ? '(管)' : ''}`;
      return {
        label, startDate: rocDate(lease?.start_date), endDate: rocDate(lease?.end_date),
        rent: bill?.rent ?? null, prev: bill?.prev_reading ?? null, curr: bill?.curr_reading ?? null,
        electricity: bill ? bill.electricity : null, carryOver: bill ? bill.carry_over : null, total: bill?.total ?? null,
        note: bill?.note ?? '', subsidy: active.some((t) => t.has_subsidy),
      };
    }),
  }));

  const label = rocPeriod(period);
  const buf = await buildMonthlyWorkbook(label, sheets);
  const filename = `${label}租金明細.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="rent-${period}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
    },
  });
}
