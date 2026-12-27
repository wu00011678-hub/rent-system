import { taipeiToday } from './dates';
import { addDays } from './late';

/** 匯款日最早可填幾天前（避免打錯年份）。 */
export const PAID_ON_MAX_DAYS = 180;

/** 一筆匯款的日期：租客填寫或管理者更正的匯款日；沒有時用上傳日（台北）。 */
export const paidDate = (p: { paid_on?: string | null; submitted_at: string }) => p.paid_on ?? taipeiToday(new Date(p.submitted_at));

/** 檢查匯款日；可用時回傳 null，否則回傳要顯示的錯誤。 */
export function checkPaidOn(date: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || addDays(date, 0) !== date) return '匯款日期格式不正確';
  if (date > today) return '匯款日期不能晚於今天';
  if (date < addDays(today, -PAID_ON_MAX_DAYS)) return '匯款日期太久以前，請確認年份與月份';
  return null;
}
