import { SubmitButton } from '@/app/SubmitButton';
import { requireAdmin } from '@/lib/auth';
import { getBuildings } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { floorOf, type FloorBankAccount } from '@/lib/bank';
import { updateBankAccount, updateBuildingAddress, updateFloorBankAccount } from '../actions';

async function getFloorData() {
  const db = await createClient();
  const [{ data: fba, error: e1 }, { data: units, error: e2 }] = await Promise.all([
    db.from('floor_bank_accounts').select('building_id, floors, bank_name, bank_code, bank_account, bank_account_holder'),
    db.from('units').select('building_id, room_no'),
  ]);
  if (e2) throw new Error(e2.message);
  // 資料表還沒建立（SQL 尚未執行）時，頁面照常顯示，只是沒有分樓層設定
  const accounts = new Map(((e1 ? [] : fba) as (FloorBankAccount & { building_id: string })[]).map((f) => [f.building_id, f]));
  const floors = new Map<string, number[]>();
  const shops = new Set((units ?? []).filter((u) => u.room_no.includes('店面')).map((u) => u.building_id));
  for (const u of units ?? []) {
    const f = floorOf(u.room_no);
    if (f == null) continue;
    const list = floors.get(u.building_id) ?? [];
    if (!list.includes(f)) list.push(f);
    floors.set(u.building_id, list.sort((a, b) => a - b));
  }
  return { accounts, floors, shops, ready: !e1 };
}

/** 棟別收款帳戶：每棟各自獨立，只有擁有者能修改（規格 4.10）。 */
export default async function BuildingsPage() {
  const [me, buildings, fd] = await Promise.all([requireAdmin(), getBuildings(), getFloorData()]);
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
      {buildings.map((b) => {
        const fa = fd.accounts.get(b.id);
        const bFloors = fd.floors.get(b.id) ?? [];
        const otherFloors = bFloors.filter((f) => !fa?.floors.includes(f));
        return (
        <div key={b.id} className="flex flex-col gap-2">
        <form action={updateBankAccount} className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-navy-800">{b.name}</h2>
            <span className="text-sm text-slate-500">綁定關鍵字：{b.address_keyword}</span>
          </div>
          {!b.bank_account && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">尚未填寫收款帳戶：{fa ? '下面「分樓層帳戶」以外的樓層' : '這棟'}不會發送帳單通知。</p>}
          {fa && <p className="rounded-lg bg-sky-50 p-2 text-sm text-sky-800">這個帳戶用於：{otherFloors.length ? otherFloors.map((f) => `${f} 樓`).join('、') : '（沒有樓層）'}（{fa.floors.map((f) => `${f} 樓`).join('、')}用下面的分樓層帳戶）</p>}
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
        {fd.ready && (b.name === '北成路' || fa) && (
        <form action={updateFloorBankAccount} className="flex flex-col gap-3 rounded-2xl border-2 border-dashed border-sky-200 bg-white p-4 shadow-sm">
          <div>
            <h3 className="font-bold text-navy-800">{b.name}・分樓層帳戶（選填）</h3>
            <p className="text-sm text-slate-500">勾選的樓層改匯入這個帳戶，其他樓層照舊用上面的帳戶。要取消：把樓層全部取消勾選後儲存。</p>
          </div>
          <input type="hidden" name="building_id" value={b.id} />
          <div className="flex flex-wrap gap-4">
            {bFloors.map((f) => (
              <label key={f} className="flex items-center gap-2 text-base">
                <input type="checkbox" name="floors" value={f} defaultChecked={fa?.floors.includes(f) ?? false} disabled={!owner} className="size-5" />
                {f} 樓{f === 1 && fd.shops.has(b.id) && '（店面）'}
              </label>
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {field('bank_name', '銀行名稱', fa?.bank_name ?? null)}
            {field('bank_code', '銀行代碼', fa?.bank_code ?? null, { inputMode: 'numeric' })}
            {field('bank_account_holder', '戶名', fa?.bank_account_holder ?? null)}
            {field('bank_account', '帳號（數字與連字號）', fa?.bank_account ?? null, { inputMode: 'numeric' })}
          </div>
          {owner && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="confirm" value="yes" required className="size-5" />
                我已確認樓層與帳戶正確（從下一則訊息開始生效）
              </label>
              <SubmitButton className="rounded-xl bg-brand-500 px-5 py-3 font-bold text-white">儲存分樓層帳戶</SubmitButton>
            </div>
          )}
        </form>
        )}
        <form action={updateBuildingAddress} className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <input type="hidden" name="building_id" value={b.id} />
          <label className="flex min-w-64 flex-1 flex-col gap-1">
            <span className="text-sm text-slate-500">{b.name}・契約地址（線上續約契約第一條，例如：台南市北區北成路73號）</span>
            <input name="address" defaultValue={b.address ?? ''} disabled={!owner} className="rounded-lg border border-slate-300 p-3 disabled:bg-slate-50" />
          </label>
          {owner && <SubmitButton className="rounded-xl bg-navy-700 px-5 py-3 font-medium text-white">儲存地址</SubmitButton>}
        </form>
        </div>
        );
      })}
    </div>
  );
}
