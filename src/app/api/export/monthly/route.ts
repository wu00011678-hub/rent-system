import { requireAdmin } from '@/lib/auth';
import { activeLease, compareRoom, getBills, getBuildings, getUnits } from '@/lib/data';
import { buildMonthlyWorkbook, type ExportSheet } from '@/lib/export';
import { settledSince } from '@/lib/settled';
import { earlierUnpaid } from '@/lib/late';
import { reportStatus } from '@/core/settled';
import { taipeiToday } from '@/core/dates';
import { isPeriod, rocDate, rocPeriod } from '@/lib/format';
import { paymentMarks } from '@/lib/payment-dates';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(req: Request) {
  await requireAdmin();
  const period = new URL(req.url).searchParams.get('period') ?? '';
  if (!isPeriod(period)) return new Response('月份格式為 YYYY-MM', { status: 400 });
  const [buildings, units, bills] = await Promise.all([getBuildings(), getUnits(), getBills(period)]);
  const billByUnit = new Map(bills.map((b) => [b.unit_id, b]));
  const db = createAdminClient();
  const today = taipeiToday();
  const [marks, settled, earlier] = await Promise.all([
    paymentMarks(db, bills.map((b) => b.id)),
    settledSince(db, `${period}-01T00:00:00+08:00`), // 確認收款一定在匯款之後，從月初查起就不會漏
    earlierUnpaid(db, period),
  ]);
  const backPay = settled.filter((s) => s.period < period && s.paidOn.slice(0, 7) === period);
  // 備註後面加上租客匯款日（遲繳仍記在原月份，對存摺用）
  const noteOf = (b: (typeof bills)[number] | undefined) => !b ? '' :
    [b.note, ...(marks.get(b.id) ?? []).map((m) => `${rocDate(m.date)}匯款`)].filter(Boolean).join('；');

  const labelOf = (u: (typeof units)[number]) => {
    const active = u.tenants.filter((t) => t.is_active);
    return `${u.room_no === '店面' ? '' : u.room_no}${active.map((t) => t.name).join('/')}${active.some((t) => t.is_manager_resident) ? '(管)' : ''}`;
  };
  const sheets: ExportSheet[] = buildings.map((b) => {
    const rooms = units.filter((u) => u.building_id === b.id).sort((x, y) => compareRoom(x.room_no, y.room_no));
    return {
    building: b.name,
    backPay: rooms.flatMap((u) => backPay.filter((s) => s.unitId === u.id).map((s) => ({
      label: labelOf(u), month: rocPeriod(s.period), amount: s.amount, paidOn: rocDate(s.paidOn),
      note: [s.settled ? '已繳清' : '部分補繳', !s.hasProof && '日期為確認收款日'].filter(Boolean).join('；'),
    }))),
    arrears: rooms.filter((u) => u.tenants.some((t) => t.is_active)).flatMap((u) => (earlier.get(u.id) ?? []).map((e) => ({
      label: labelOf(u), month: rocPeriod(e.period), owed: e.status === 'draft' ? null : e.owed,
    }))),
    rows: rooms.map((u) => {
      const bill = billByUnit.get(u.id), lease = activeLease(u.leases);
      const active = u.tenants.filter((t) => t.is_active);
      const st = bill && reportStatus(bill, today.slice(0, 7));
      return {
        label: labelOf(u), status: st?.status ?? '', owed: st?.owed ?? null, startDate: rocDate(lease?.start_date), endDate: rocDate(lease?.end_date),
        rent: bill?.rent ?? null, prev: bill?.prev_reading ?? null, curr: bill?.curr_reading ?? null,
        electricity: bill ? bill.electricity : null, carryOver: bill ? bill.carry_over : null, total: bill?.total ?? null,
        note: noteOf(bill), subsidy: active.some((t) => t.has_subsidy),
      };
    }),
    };
  });

  const label = rocPeriod(period);
  const buf = await buildMonthlyWorkbook(label, sheets, rocDate(today));
  const filename = `${label}租金明細.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="rent-${period}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
    },
  });
}
