import { SubmitButton } from '@/app/SubmitButton';
import { requireAdmin } from '@/lib/auth';
import { getUnits } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { setInitialWaterReading, updateSetting } from '../actions';

const LABELS: [string, string, string][] = [
  ['electric_rate', '電費單價（元／度）', '5'],
  ['water_rate', '店面水費單價（元／度，空白＝尚未設定）', ''],
  ['reminder_days', '繳費提醒日（以逗號分隔）', '10,15,22'],
  ['due_day', '繳款截止日', '10'],
  ['lease_alert_days', '合約到期提醒（剩幾天）', '45,30'],
  ['water_reading_months', '店面抄水表月份', '6,12'],
  ['line_push_monthly_cap', 'LINE 每月推播上限', '200'],
  ['low_priority_cap', 'P2–P4 推播上限', '100'],
];

const show = (v: unknown) => (v == null ? '' : Array.isArray(v) ? v.join(',') : String(v));

export default async function SettingsPage() {
  const me = await requireAdmin();
  const owner = me.role === 'owner';
  const db = await createClient();
  const [{ data: settings }, units, { data: water }] = await Promise.all([
    db.from('settings').select('key, value'),
    getUnits(),
    db.from('meter_readings').select('unit_id, period, reading').eq('meter_type', 'water').order('submitted_at', { ascending: false }),
  ]);
  const values = new Map((settings ?? []).map((s) => [s.key as string, s.value as unknown]));
  const shops = units.filter((u) => u.type === 'shop');

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-bold text-navy-800">營運參數</h2>
        {!owner && <p className="mb-3 text-sm text-orange-700">只有擁有者可以修改。</p>}
        <ul className="flex flex-col gap-3">
          {LABELS.map(([key, label, placeholder]) => (
            <li key={key}>
              <form action={updateSetting} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="key" value={key} />
                <label className="flex flex-1 flex-col gap-1">
                  <span className="text-sm text-slate-500">{label}</span>
                  <input name="value" defaultValue={show(values.get(key))} placeholder={placeholder} disabled={!owner} className="rounded-lg border border-slate-300 p-3 disabled:bg-slate-50" />
                </label>
                {owner && <SubmitButton className="rounded-lg bg-navy-700 px-4 py-3 text-white">儲存</SubmitButton>}
              </form>
            </li>
          ))}
        </ul>
      </section>
      {shops.map((u) => {
        const last = (water ?? []).find((w) => w.unit_id === u.id);
        return (
          <section key={u.id} className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-1 text-lg font-bold text-navy-800">店面上期水表度數</h2>
            <p className="mb-3 text-sm text-slate-500">
              {last ? `目前最新：${last.period} ${last.reading} 度` : '尚未輸入。上線時輸入一次，之後由租客每年 6、12 月上傳。'}
            </p>
            <form action={setInitialWaterReading} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="unit_id" value={u.id} />
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">抄表月份</span>
                <input name="period" type="month" required className="rounded-lg border border-slate-300 p-3" /></label>
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">度數</span>
                <input name="reading" inputMode="decimal" required className="w-32 rounded-lg border border-slate-300 p-3" /></label>
              <SubmitButton className="rounded-lg bg-navy-700 px-4 py-3 text-white">儲存</SubmitButton>
            </form>
          </section>
        );
      })}
    </div>
  );
}
