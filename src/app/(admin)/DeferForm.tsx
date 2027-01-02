import { SubmitButton } from '@/app/SubmitButton';
import { taipeiToday } from '@/core/dates';
import { addDays, deferralState, MAX_DEFER_DAYS, monthDay } from '@/core/late';
import { LockForm } from './LockForm';
import { setDeferral } from './payments/actions';

interface DeferBill { id: string; status: string; deferred_until?: string | null }

/** 延後繳標籤：藍色＝還沒到約定日；紅色＝約定日已到還沒繳。 */
export function DeferBadge({ bill }: { bill: DeferBill }) {
  const s = deferralState(bill, taipeiToday());
  if (!s) return null;
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${s === 'waiting' ? 'bg-sky-100 text-sky-800' : 'bg-red-600 text-white'}`}>
    {s === 'waiting' ? `延後繳・約定 ${monthDay(bill.deferred_until!)}` : `約定 ${monthDay(bill.deferred_until!)} 已到・未繳`}</span>;
}

export function LateBadge({ months }: { months?: string[] }) {
  if (!months) return null;
  return <span className="inline-block whitespace-nowrap rounded-full bg-amber-200 px-2 py-0.5 text-xs font-bold text-amber-900">經常遲繳（{months.length} 次）</span>;
}

/** 填約定日期 → 標為延後繳；已有約定時可改日期或取消。 */
export function DeferForm({ bill, back }: { bill: DeferBill; back: string }) {
  const today = taipeiToday();
  if (!['draft', 'issued', 'partial'].includes(bill.status)) return null;
  const hidden = <><input type="hidden" name="bill_id" value={bill.id} /><input type="hidden" name="back" value={back} /></>;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer whitespace-nowrap py-1 text-brand-600 underline">{bill.deferred_until ? '改約定日期' : '設延後繳'}</summary>
      <div className="mt-1 flex flex-wrap items-end gap-2">
        <LockForm action={setDeferral} saved={!!bill.deferred_until} saveLabel="儲存" buttonClassName="whitespace-nowrap rounded-lg bg-navy-700 px-3 py-2 text-white" className="flex flex-wrap items-end gap-2">{hidden}
          <label className="flex flex-col gap-1"><span className="text-xs text-slate-500">約定哪一天繳</span>
            <input type="date" name="date" required min={addDays(today, 1)} max={addDays(today, MAX_DEFER_DAYS)} defaultValue={bill.deferred_until ?? ''}
              className="rounded-lg border border-slate-300 p-2" /></label>
        </LockForm>
        {bill.deferred_until && <form action={setDeferral}>{hidden}<input type="hidden" name="date" value="" />
          <SubmitButton className="whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2">取消延後</SubmitButton></form>}
      </div>
    </details>
  );
}
