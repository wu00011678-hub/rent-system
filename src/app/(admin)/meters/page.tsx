import { SubmitButton } from '@/app/SubmitButton';
import { compareRoom, getBuildings, getUnits } from '@/lib/data';
import { currentPeriod, isPeriod, rocPeriod } from '@/lib/format';
import { latestByUnit } from '@/lib/meter';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { PeriodPicker } from '../PeriodPicker';
import { setReading } from './actions';

function prevPeriod(p: string) {
  const [y, m] = p.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
}

/** 電表總表：每間房的上期度數、本月上傳度數與照片；可補登或更正度數。 */
export default async function MetersPage({ searchParams }: { searchParams: Promise<{ period?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const period = isPeriod(sp.period) ? sp.period : currentPeriod();
  const last = prevPeriod(period);
  const db = await createClient();
  const [buildings, units, { data: bills }, { data: meters }] = await Promise.all([
    getBuildings(), getUnits(),
    db.from('bills').select('unit_id, period, curr_reading').lte('period', period),
    db.from('meter_readings').select('unit_id, period, reading, submitted_at, photo_path, flag').eq('meter_type', 'electric').lte('period', period),
  ]);
  const prevMap = latestByUnit(bills ?? [], meters ?? [], period);
  const thisMonth = new Map<string, { reading: number; photo_path: string | null; flag: string }>();
  for (const m of [...(meters ?? [])].sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))) {
    if (m.period === period) thisMonth.set(m.unit_id, m);
  }
  // 電表照：私有空間，產生 10 分鐘有效的簽章網址
  const paths = [...thisMonth.values()].map((m) => m.photo_path).filter((p): p is string => !!p);
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data } = await createAdminClient().storage.from('meter-photos').createSignedUrls(paths, 600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  const back = `/meters?period=${period}`;
  const missingPrev = units.filter((u) => u.type === 'room' && u.status === 'occupied' && prevMap.get(u.id)?.period !== last).length;

  return (
    <div className="flex flex-col gap-4">
      <PeriodPicker path="/meters" period={period} />
      {sp.ok && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">已儲存。</p>}
      {sp.err && <p className="rounded-lg bg-red-50 p-3 text-red-700">{sp.err}</p>}
      <p className="rounded-xl bg-white p-3 text-sm text-slate-600">
        「上期度數」是計算 {rocPeriod(period)}電費的起點，應該是 {rocPeriod(last)}的電表度數。
        {missingPrev > 0 && <b className="text-orange-700"> 目前有 {missingPrev} 間房沒有{rocPeriod(last)}的度數，系統暫時用更早的度數，請補登。</b>}
      </p>
      {buildings.map((b) => {
        const rows = units.filter((u) => u.building_id === b.id && u.type === 'room').sort((x, y) => compareRoom(x.room_no, y.room_no));
        if (!rows.length) return null;
        return (
          <section key={b.id} className="rounded-2xl bg-white p-3 shadow-sm">
            <h2 className="mb-2 px-1 text-lg font-bold text-navy-800">{b.name}</h2>
            <ul className="divide-y divide-slate-100">
              {rows.map((u) => {
                const prev = prevMap.get(u.id), now = thisMonth.get(u.id);
                const stale = !prev || prev.period !== last;
                const names = u.tenants.filter((t) => t.is_active).map((t) => t.name).join('/') || '（空房）';
                return (
                  <li key={u.id} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-32 flex-1">
                      <div className="font-medium">{u.room_no} {names}</div>
                      <div className={`text-sm ${stale ? 'text-orange-700' : 'text-slate-500'}`}>
                        上期：{prev ? `${prev.reading}（${rocPeriod(prev.period)}）` : '無紀錄'}{stale && '・需補登'}
                      </div>
                      <div className="text-sm text-slate-500">
                        本月上傳：{now ? <>{now.reading}{prev && ` ・用電 ${now.reading - prev.reading} 度`}{now.flag === 'abnormal' && <span className="ml-1 text-red-600">用電異常</span>}
                          {now.photo_path && signed.get(now.photo_path) && <a href={signed.get(now.photo_path)} target="_blank" rel="noreferrer" className="ml-2 text-brand-600 underline">看照片</a>}</> : '尚未上傳'}
                      </div>
                    </div>
                    <form action={setReading} className="flex items-end gap-2">
                      <input type="hidden" name="unit_id" value={u.id} /><input type="hidden" name="back" value={back} />
                      <label className="flex flex-col gap-1"><span className="text-xs text-slate-500">月份</span>
                        <input type="month" name="period" defaultValue={last} className="w-36 rounded-lg border border-slate-300 p-2" /></label>
                      <label className="flex flex-col gap-1"><span className="text-xs text-slate-500">度數</span>
                        <input name="reading" inputMode="decimal" required className="w-24 rounded-lg border border-slate-300 p-2 text-center" /></label>
                      <SubmitButton className="rounded-lg bg-navy-700 px-3 py-2 text-white">補登</SubmitButton>
                    </form>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
