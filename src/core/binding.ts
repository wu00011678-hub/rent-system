import type { Building, Tenant, Unit } from './types';

export interface ParsedBinding { building: Building; roomNo: string; phoneLast4: string }
export type ParseResult = { ok: true; value: ParsedBinding } | { ok: false };

/** 全形轉半形、移除空白、英文大寫。 */
export function normalizeBindingText(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}

/** "仁和路3A5011" → 仁和路 / 3A / 5011。以最長棟別關鍵字優先比對。 */
export function parseBinding(text: string, buildings: Building[]): ParseResult {
  const s = normalizeBindingText(text);
  const candidates = [...buildings].sort((a, b) => b.addressKeyword.length - a.addressKeyword.length);
  const building = candidates.find((b) => s.startsWith(b.addressKeyword.normalize('NFKC').toUpperCase()));
  if (!building) return { ok: false };
  const rest = s.slice(building.addressKeyword.length);
  if (rest.length < 5) return { ok: false };
  const phoneLast4 = rest.slice(-4);
  const roomNo = rest.slice(0, -4);
  if (!/^\d{4}$/.test(phoneLast4)) return { ok: false };
  if (!/^[0-9A-Z\u4e00-\u9fff]{1,6}$/.test(roomNo)) return { ok: false };
  return { ok: true, value: { building, roomNo, phoneLast4 } };
}

/** 房號與手機後四碼都要符合：房間存在、有在租租客、後四碼相符。 */
export function matchTenant(p: ParsedBinding, units: Unit[], tenants: Tenant[]): Tenant | null {
  const unit = units.find((u) => u.buildingId === p.building.id && u.roomNo.toUpperCase() === p.roomNo);
  if (!unit) return null;
  return tenants.find((t) => t.unitId === unit.id && t.isActive && t.phoneLast4 === p.phoneLast4) ?? null;
}

/** 同一 LINE 帳號 15 分鐘內失敗 5 次即鎖定。 */
export function isLocked(failureTimes: number[], nowMs: number, max = 5, windowMs = 15 * 60_000): boolean {
  return failureTimes.filter((t) => nowMs - t < windowMs).length >= max;
}

export const BIND_FAIL_MESSAGE = '資料不符，請確認格式，或聯絡管理員';
