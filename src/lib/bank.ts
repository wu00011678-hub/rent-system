import type { BankInfo } from './line/messages';

/** 分樓層帳戶（floor_bank_accounts 一列）。 */
export interface FloorBankAccount extends BankInfo { floors: number[] }

/** 房號 → 樓層：「3A」「3F」→ 3；「店面」→ 1；看不出來回傳 null。 */
export function floorOf(roomNo: string): number | null {
  if (roomNo.includes('店面')) return 1;
  const m = /^(\d+)/.exec(roomNo.trim());
  return m ? Number(m[1]) : null;
}

const pick = (b: BankInfo): BankInfo => ({ bank_name: b.bank_name, bank_code: b.bank_code, bank_account: b.bank_account, bank_account_holder: b.bank_account_holder });

/**
 * 這間房該匯入的帳戶：所在樓層有分樓層帳戶就用它，否則用棟別帳戶。
 * floor_bank_accounts 由 Supabase 巢狀查詢帶回（可能是陣列、單一物件或 null）。
 */
export function bankForRoom(
  building: BankInfo & { floor_bank_accounts?: FloorBankAccount | FloorBankAccount[] | null },
  roomNo: string,
): BankInfo {
  const raw = building.floor_bank_accounts;
  const list = raw == null ? [] : Array.isArray(raw) ? raw : [raw];
  const floor = floorOf(roomNo);
  const hit = floor == null ? undefined : list.find((f) => f.bank_account && f.floors?.includes(floor));
  return pick(hit ?? building);
}

/** 給 Supabase select 用：棟別帳戶 + 分樓層帳戶。 */
export const BANK_COLS = 'bank_name, bank_code, bank_account, bank_account_holder, floor_bank_accounts(floors, bank_name, bank_code, bank_account, bank_account_holder)';
