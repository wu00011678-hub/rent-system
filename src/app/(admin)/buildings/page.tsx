import { SubmitButton } from '@/app/SubmitButton';
import { requireAdmin } from '@/lib/auth';
import { getBuildings } from '@/lib/data';
import { updateBankAccount, updateBuildingAddress } from '../actions';

/** 棟別收款帳戶：每棟各自獨立，只有擁有者能修改（規格 4.10）。 */
export default async function BuildingsPage() {
  const [me, buildings] = await Promise.all([requireAdmin(), getBuildings()]);
  const owner = me.role === 'owner';
  const field = (name: string, label: string, value: string | null, extra: Record<string, string> = {}) => (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-slate-500">{label}</span>
      <input name={name} defaultValue={value ?? ''} disabled={!owner} className="rounded-lg border border-slate-300 p-3 disabled:bg-slate-50" {...extra} />
    </label>
  );
  return (
    <div className="flex flex-col gap-4">
      {!owner && <p className="rounded-xl bg-orange-50 p-3 text-orange-800">收款帳戶只有擁有者可以修改。</p>}
      {buildings.map((b) => (
        <div key={b.id} className="flex flex-col gap-2">
        <form action={updateBankAccount} className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-navy-800">{b.name}</h2>
            <span className="text-sm text-slate-500">綁定關鍵字：{b.address_keyword}</span>
          </div>
          {!b.bank_account && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">尚未填寫收款帳戶：這棟不會發送帳單通知。</p>}
          <input type="hidden" name="building_id" value={b.id} />
          <div className="grid gap-3 md:grid-cols-2">
            {field('bank_name', '銀行名稱', b.bank_name)}
            {field('bank_code', '銀行代碼', b.bank_code, { inputMode: 'numeric' })}
            {field('bank_account_holder', '戶名', b.bank_account_holder)}
            {field('bank_account', '帳號（數字與連字號）', b.bank_account, { inputMode: 'numeric' })}
          </div>
          {owner && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="confirm" value="yes" required className="size-5" />
                我已確認帳戶正確（新帳戶從下一則訊息開始生效）
              </label>
              <SubmitButton className="rounded-xl bg-brand-500 px-5 py-3 font-bold text-white">儲存</SubmitButton>
            </div>
          )}
        </form>
        <form action={updateBuildingAddress} className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <input type="hidden" name="building_id" value={b.id} />
          <label className="flex min-w-64 flex-1 flex-col gap-1">
            <span className="text-sm text-slate-500">{b.name}・契約地址（線上續約契約第一條，例如：台南市北區北成路73號）</span>
            <input name="address" defaultValue={b.address ?? ''} disabled={!owner} className="rounded-lg border border-slate-300 p-3 disabled:bg-slate-50" />
          </label>
          {owner && <SubmitButton className="rounded-xl bg-navy-700 px-5 py-3 font-medium text-white">儲存地址</SubmitButton>}
        </form>
        </div>
      ))}
    </div>
  );
}
