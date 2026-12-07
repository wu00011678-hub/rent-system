import type { Priority } from './types';
import { PRIORITY_RANK } from './reminders';

export interface QuotaState {
  used: number;          // 本月已推播則數（以 LINE 回報為準）
  lowUsed: number;       // 其中 P2–P4 已用則數
  cap?: number;          // 輕用量 200
  lowCap?: number;       // P2–P4 合計上限 100
}
export interface Gated<T> { send: T[]; deferred: T[]; warn70: boolean; used: number; lowUsed: number }

/**
 * 額度控管：
 * - P0／P1 保留額度，達 cap 才停。
 * - P2–P4 合計不得超過 lowCap，且總用量達 90% 即停止。
 * - 用量跨過 70% 時 warn70=true（通知管理員）。
 * 被延後的訊息進後台「待人工發送」。
 */
export function gateByQuota<T extends { priority: Priority }>(items: T[], state: QuotaState): Gated<T> {
  const cap = state.cap ?? 200, lowCap = state.lowCap ?? 100;
  let used = state.used, lowUsed = state.lowUsed;
  const startedBelow70 = used < cap * 0.7;
  const send: T[] = [], deferred: T[] = [];
  const ordered = [...items].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  for (const m of ordered) {
    const low = PRIORITY_RANK[m.priority] >= PRIORITY_RANK.P2;
    const allowed = used < cap && (!low || (lowUsed < lowCap && used < cap * 0.9));
    if (allowed) { send.push(m); used++; if (low) lowUsed++; } else deferred.push(m);
  }
  return { send, deferred, warn70: startedBelow70 && used >= cap * 0.7, used, lowUsed };
}

/** 管理員每日 20:00 彙整；沒有事件就不發（回傳 null，不佔額度）。 */
export function buildAdminDigest(events: { label: string; count: number }[]): string | null {
  const lines = events.filter((e) => e.count > 0).map((e) => `${e.label}：${e.count}`);
  return lines.length ? ['【每日彙整】', ...lines].join('\n') : null;
}
