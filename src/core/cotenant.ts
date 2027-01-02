import { daysInMonth, proratedRent } from './tenancy';

/** 新增共同承租人時預填的加價：每間套房多一人加 1,000；北成路目前不加價、店面不適用（都可在畫面上改）。 */
export function defaultCotenantFee(buildingName: string, isShop = false): number {
  return isShop || buildingName.includes('北成路') ? 0 : 1000;
}

/** 實際要收的加價：房間有 2 位以上在租租客才收，共同承租人退出後自動停收。 */
export function cotenantFeeDue(fee: number | null | undefined, activeTenants: number): number {
  return activeTenants > 1 ? fee ?? 0 : 0;
}

/** 已開出的當月帳單套用加價後的租金；入住首期依原本的計租天數（入住日＝繳費期限日）按日計算。 */
export function billRentWithFee(bill: { kind: string; due_date: string | null }, rent: number, fee: number): number {
  if (bill.kind !== 'move_in' || !bill.due_date) return rent + fee;
  const dim = daysInMonth(bill.due_date), days = dim - Number(bill.due_date.slice(8, 10)) + 1;
  return proratedRent(rent + fee, days, dim);
}
