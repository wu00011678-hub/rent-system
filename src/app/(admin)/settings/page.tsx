import { SubmitButton } from '@/app/SubmitButton';
import { requireAdmin } from '@/lib/auth';
import { getUnits } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { setInitialWaterReading, updateSetting } from '../actions';
import { createAdminClient } from '@/lib/supabase/admin';
import { LockForm } from '../LockForm';
import { addViewer, createAdminBindCode, removeViewer, renewViewerCode, sendDigestNow, unbindAdminLine } from './line-actions';

const OK_TEXT: Record<string, string> = {
  unbound: '已解除管理員 LINE 綁定。',
  viewer_removed: '已移除檢視者，之後不會再發送摘要給對方。',
  digest: '已發送摘要到 LINE。',
  digest_dup: '今天已經發送過摘要，不再重複發送。可在聊天室傳「摘要」查看。',
  digest_empty: '目前沒有需要處理的事項，所以沒有發送。可在聊天室傳「摘要」查看。',
};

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

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const me = await requireAdmin();
  const { data: line } = await createAdminClient().from('admins').select('line_user_id, line_bind_code, line_bind_expires').eq('id', me.id).maybeSingle();
  const codeValid = !!line?.line_bind_code && !!line.line_bind_expires && Date.parse(line.line_bind_expires) > Date.now();
  const owner = me.role === 'owner';
  const { data: viewers } = owner
    ? await createAdminClient().from('digest_viewers').select('id, name, line_user_id, bind_code, bind_expires').order('created_at')
    : { data: null };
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
      {sp.ok && OK_TEXT[sp.ok] && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{OK_TEXT[sp.ok]}</p>}
      {sp.err && <p className="rounded-lg bg-red-50 p-3 text-red-700">{sp.err}</p>}
      <section id="line" className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-lg font-bold text-navy-800">管理員 LINE 通知</h2>
        <p className="mb-3 text-sm text-slate-500">每天晚上 8 點收到管理摘要（沒有事項時不發送）；租客上傳匯款證明、回報緊急報修時立即通知。</p>
        {line?.line_user_id ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">✓ 已綁定</span>
            <form action={sendDigestNow}><SubmitButton className="rounded-lg bg-navy-700 px-4 py-2 text-white">現在發一次摘要</SubmitButton></form>
            <form action={unbindAdminLine}><SubmitButton className="rounded-lg border border-slate-300 px-4 py-2">解除綁定</SubmitButton></form>
            <p className="w-full text-sm text-slate-500">也可以隨時在官方帳號聊天室傳「摘要」查看（不佔推播額度）。按「現在發一次摘要」時，下方已綁定的檢視者也會收到。</p>
          </div>
        ) : codeValid ? (
          <div className="rounded-xl bg-orange-50 p-4">
            <p className="text-sm text-slate-600">請在 15 分鐘內，用您的 LINE 到「租屋管理小幫手」聊天室傳送：</p>
            <p className="my-2 select-all text-2xl font-bold tracking-wider text-navy-800">管理員綁定 {line!.line_bind_code}</p>
            <p className="text-sm text-slate-600">收到「管理員通知綁定成功」後，重新整理此頁即可。</p>
          </div>
        ) : (
          <form action={createAdminBindCode}><SubmitButton className="rounded-lg bg-navy-700 px-4 py-2 text-white">產生綁定碼</SubmitButton></form>
        )}
      </section>
      {owner && (
        <section id="viewers" className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="mb-1 text-lg font-bold text-navy-800">檢視者（只收摘要）</h2>
          <p className="mb-3 text-sm text-slate-500">每天晚上 8 點在自己的 LINE 收到同一份管理摘要，不能登入後台。摘要含租客姓名與未繳金額，請只加信任的人。每人每次算一則推播。</p>
          <ul className="flex flex-col gap-3">
            {(viewers ?? []).map((v) => {
              const valid = !!v.bind_code && !!v.bind_expires && Date.parse(v.bind_expires) > Date.now();
              return (
                <li key={v.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="flex-1">{v.name}</b>
                    {v.line_user_id ? <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">✓ 已綁定</span>
                      : <span className="rounded-full bg-orange-50 px-3 py-1 text-orange-700">{valid ? '等待綁定' : '綁定碼已過期'}</span>}
                    {!v.line_user_id && !valid && (
                      <form action={renewViewerCode}><input type="hidden" name="id" value={v.id} /><SubmitButton className="rounded-lg bg-navy-700 px-4 py-2 text-white">重新產生綁定碼</SubmitButton></form>
                    )}
                    <form action={removeViewer}><input type="hidden" name="id" value={v.id} /><SubmitButton className="rounded-lg border border-slate-300 px-4 py-2">移除</SubmitButton></form>
                  </div>
                  {!v.line_user_id && valid && (
                    <div className="mt-3 rounded-xl bg-orange-50 p-4">
                      <p className="text-sm text-slate-600">請對方先把「租屋管理小幫手」加為好友，24 小時內在聊天室傳送：</p>
                      <p className="my-2 select-all text-2xl font-bold tracking-wider text-navy-800">摘要綁定 {v.bind_code}</p>
                      <p className="text-sm text-slate-600">對方收到「綁定成功」後，重新整理此頁即可。</p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <form action={addViewer} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex flex-1 flex-col gap-1"><span className="text-sm text-slate-500">稱呼</span>
              <input name="name" required maxLength={30} className="rounded-lg border border-slate-300 p-3" /></label>
            <SubmitButton className="rounded-lg bg-navy-700 px-4 py-3 text-white">新增檢視者</SubmitButton>
          </form>
        </section>
      )}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-bold text-navy-800">營運參數</h2>
        {!owner && <p className="mb-3 text-sm text-orange-700">只有擁有者可以修改。</p>}
        <ul className="flex flex-col gap-3">
          {LABELS.map(([key, label, placeholder]) => (
            <li key={key}>
              <LockForm action={updateSetting} owner={owner} saved={show(values.get(key)) !== ''} saveLabel="儲存" buttonClassName="rounded-lg bg-navy-700 px-4 py-3 text-white" className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="key" value={key} />
                <label className="flex flex-1 flex-col gap-1">
                  <span className="text-sm text-slate-500">{label}</span>
                  <input name="value" defaultValue={show(values.get(key))} placeholder={placeholder} disabled={!owner} className="rounded-lg border border-slate-300 p-3 disabled:bg-slate-50" />
                </label>
              </LockForm>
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
            <LockForm action={setInitialWaterReading} saved={!!last} saveLabel="儲存" buttonClassName="rounded-lg bg-navy-700 px-4 py-3 text-white" className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="unit_id" value={u.id} />
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">抄表月份</span>
                <input name="period" type="month" required defaultValue={last?.period ?? ''} className="rounded-lg border border-slate-300 p-3" /></label>
              <label className="flex flex-col gap-1"><span className="text-sm text-slate-500">度數</span>
                <input name="reading" inputMode="decimal" required defaultValue={last?.reading ?? ''} className="w-32 rounded-lg border border-slate-300 p-3" /></label>
            </LockForm>
          </section>
        );
      })}
    </div>
  );
}
