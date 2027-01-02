import { getSetting } from '@/lib/tenant-context';
import { dayOfMonth, taipeiToday } from '@/core/dates';
import { compareRoom, getBuildings, getUnits } from '@/lib/data';
import { currentPeriod, isPeriod, rocPeriod } from '@/lib/format';
import { latestByUnit, unpaidBlanks, type UnpaidBlank } from '@/lib/meter';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { DeferBadge } from '../DeferForm';
import { PeriodPicker } from '../PeriodPicker';
import { LockListButtons, LockListForm, LockListInput } from '../LockForm';
import { setReadings } from './actions';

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
    db.from('bills').select('*').lte('period', period),
    db.from('meter_readings').select('unit_id, period, reading, submitted_at, submitted_by, photo_path, flag').eq('meter_type', 'electric').lte('period', period),
  ]);
  const uploadWin = await getSetting<{ from: number; to: number }>(db, 'upload_window', { from: 1, to: 9 });
  const isLate = (submittedAt: string) => dayOfMonth(taipeiToday(new Date(submittedAt))) > uploadWin.to;
  const prevMap = latestByUnit(bills ?? [], meters ?? [], period);
  const thisMonth = new Map<string, { reading: number; photo_path: string | null; flag: string; submitted_at: string; submitted_by: string | null }>();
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
  // 度數空白又還沒繳租金的房間（空房不算）
  const unpaid = new Map<string, UnpaidBlank[]>();
  for (const u of units) {
    if (u.type !== 'room' || !u.tenants.some((t) => t.is_active)) continue;
    const own = (bills ?? []).filter((b) => b.unit_id === u.id);
    const flags = unpaidBlanks(own, [period, last], (p) => p === period
      ? thisMonth.has(u.id) || own.some((b) => b.period === p && b.curr_reading != null)
      : prevMap.get(u.id)?.period === p);
    if (flags.length) unpaid.set(u.id, flags);
  }
  const back = `/meters?period=${period}`;
  const missingPrev = units.filter((u) => u.type === 'room' && u.status === 'occupied' && prevMap.get(u.id)?.period !== last).length;

  return (
    <div className="flex flex-col gap-4">
      <PeriodPicker path="/meters" period={period} />
      {sp.ok && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{sp.ok === '0' ? '沒有變更。' : `已儲存 ${sp.ok} 間房的度數。`}</p>}
      {sp.err && <p className="rounded-lg bg-red-50 p-3 text-red-700">{sp.err}</p>}
      <p className="rounded-xl bg-white p-3 text-sm text-slate-600">
        「上期度數」是計算 {rocPeriod(period)}電費的起點，應該是 {rocPeriod(last)}的電表度數。
        {missingPrev > 0 && <b className="text-orange-700"> 目前有 {missingPrev} 間房沒有{rocPeriod(last)}的度數，請在下面填入後按「儲存這一棟」。</b>}
        {' '}灰色的度數已鎖住，要更正請先按「更改」；空白的房間可以直接填。
        {' '}<b className="text-red-700">紅色</b>＝度數空白，而且那個月的租金還沒收到。
      </p>
      {buildings.map((b) => {
        const rows = units.filter((u) => u.building_id === b.id && u.type === 'room').sort((x, y) => compareRoom(x.room_no, y.room_no));
        if (!rows.length) return null;
        const unpaidCount = rows.filter((u) => unpaid.has(u.id)).length;
        const filled = rows.filter((u) => prevMap.get(u.id)?.period === last).length;
        const buttons = <LockListButtons hasSaved={filled > 0} hasBlank={filled < rows.length} saveLabel="儲存這一棟" />;
        return (
          <LockListForm key={`${period}-${b.id}`} action={setReadings} className="rounded-2xl bg-white p-3 shadow-sm">
            <input type="hidden" name="period" value={last} /><input type="hidden" name="back" value={back} />
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <h2 className="text-lg font-bold text-navy-800">{b.name}
                {unpaidCount > 0 && <span className="ml-2 text-sm text-red-700">空白未繳 {unpaidCount} 間</span>}</h2>
              {buttons}
            </div>
            <ul className="divide-y divide-slate-100">
              {rows.map((u) => {
                const prev = prevMap.get(u.id), now = thisMonth.get(u.id);
                const stale = !prev || prev.period !== last;
                const names = u.tenants.filter((t) => t.is_active).map((t) => t.name).join('/') || '（空房）';
                const flags = unpaid.get(u.id);
                const current = !stale && prev ? String(prev.reading) : '';
                return (
                  <li key={u.id} className={`flex flex-wrap items-center gap-3 py-3 ${flags ? 'border-l-4 border-l-red-600 bg-red-50 px-3' : ''}`}>
                    <div className="min-w-32 flex-1">
                      <div className="font-medium">{u.room_no} {names}</div>
                      {flags?.map((f) => (
                        <div key={f.period} className="my-1 mr-1 inline-block rounded-full bg-red-600 px-2.5 py-0.5 text-sm font-bold text-white">{Number(f.period.slice(5))}月空白・{f.partial ? '未繳清' : '未繳租金'}</div>
                      ))}
                      {flags?.map((f) => { const own = (bills ?? []).find((x) => x.unit_id === u.id && x.period === f.period && x.kind === 'regular'); return own && <DeferBadge key={`d${f.period}`} bill={own} />; })}
                      {stale && <div className="text-sm text-orange-700">尚無{rocPeriod(last)}度數{prev && `（最近一次：${prev.reading}，${rocPeriod(prev.period)}）`}</div>}
                      <div className="text-sm text-slate-500">
                        本月上傳：{now ? <>{now.reading}{prev && ` ・用電 ${now.reading - prev.reading} 度`}{now.flag === 'abnormal' && <span className="ml-1 text-red-600">用電異常</span>}
                          {now.submitted_by && isLate(now.submitted_at) && <span className="ml-1 text-orange-600">逾期（{Number(taipeiToday(new Date(now.submitted_at)).slice(8))} 日上傳）</span>}
                          {now.photo_path && signed.get(now.photo_path) && <a href={signed.get(now.photo_path)} target="_blank" rel="noreferrer" className="ml-2 text-brand-600 underline">看照片</a>}</> : '尚未上傳'}
                      </div>
                    </div>
                    <label className="flex flex-col gap-1"><span className="text-xs text-slate-500">上期度數（{rocPeriod(last)}）</span>
                      <input type="hidden" name={`o_${u.id}`} value={current} />
                      <LockListInput name={`r_${u.id}`} inputMode="decimal" defaultValue={current} placeholder="填入度數"
                        className={`w-32 rounded-lg border p-2 text-center ${stale ? 'border-orange-400 bg-orange-50' : 'border-slate-300'}`} /></label>
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 flex justify-end">{buttons}</div>
          </LockListForm>
        );
      })}
    </div>
  );
}
