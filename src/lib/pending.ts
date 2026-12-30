import { deferralState, monthDay } from '@/core/late';

/**
 * 管理摘要「還沒上傳」名單：只列已綁定 LINE 的房間（未綁定的租客收不到提醒，列出來只是雜訊）。
 * - 電表：本月帳單還在「待度數」、本月沒有任何度數紀錄（租客上傳或後台補登都算），店面與入住當月除外。
 * - 匯款：未繳／短繳且沒有回報匯款的帳單；本月帳單從 10 日（繳費日）起才列，前幾個月沒繳的一律列出。
 * 暫停提醒（reminders_paused，例如 115年12月照舊方式收）的帳單不列。
 */
export interface PendingUnit { id: string; building: string; room_no: string; type: string; names: string[] }
export interface PendingBill { unit_id: string; period: string; status: string; kind: string; total: number; paid_amount: number; reminders_paused: boolean; deferred_until?: string | null }
export interface PendingItem { building: string; room_no: string; names: string[]; period: string; owed?: number }

const PAY_FROM_DAY = 10;

export function findPending(input: { today: string; units: PendingUnit[]; bills: PendingBill[]; readUnitIds: Set<string> }) {
  const period = input.today.slice(0, 7);
  const day = Number(input.today.slice(8, 10));
  const unitById = new Map(input.units.map((u) => [u.id, u]));
  const meter: PendingItem[] = [];
  const payment: PendingItem[] = [];
  for (const b of input.bills) {
    const u = unitById.get(b.unit_id);
    if (!u || b.reminders_paused || b.kind === 'final' || b.period > period) continue;
    const item = { building: u.building, room_no: u.room_no, names: u.names, period: b.period };
    if (b.period === period && b.status === 'draft' && b.kind === 'regular' && u.type !== 'shop' && !input.readUnitIds.has(u.id)) meter.push(item);
    if (deferralState(b, input.today)) continue; // 延後繳另外列（formatDeferrals）
    if ((b.status === 'issued' || b.status === 'partial') && (b.period < period || day >= PAY_FROM_DAY)) {
      payment.push({ ...item, owed: b.total - b.paid_amount });
    }
  }
  return { meter: sortItems(meter), payment: sortItems(payment) };
}

function roomKey(r: string) { const n = parseInt(r, 10); return Number.isNaN(n) ? 9999 : n; }
function sortItems(xs: PendingItem[]) {
  return xs.sort((a, b) => a.building.localeCompare(b.building, 'zh-TW') || roomKey(a.room_no) - roomKey(b.room_no)
    || a.room_no.localeCompare(b.room_no) || a.period.localeCompare(b.period));
}

const roc = (p: string) => `${Number(p.slice(0, 4)) - 1911}年${Number(p.slice(5, 7))}月`;
const who = (x: PendingItem) => `${x.room_no === '店面' ? '店面' : x.room_no} ${x.names.join('/')}`.trim();

/** 依棟分組，一棟一行，例如「仁和路：2A 王小明、3B 陳美玲」。 */
function byBuilding(xs: PendingItem[], label: (x: PendingItem) => string) {
  const groups = new Map<string, string[]>();
  for (const x of xs) groups.set(x.building, [...(groups.get(x.building) ?? []), label(x)]);
  return [...groups.entries()].map(([b, ys]) => `　${b}：${ys.join('、')}`);
}

/** 摘要裡的文字段落；兩份名單都空時回傳空陣列。 */
export function formatPending(p: ReturnType<typeof findPending>, today: string): string[] {
  const out: string[] = [];
  const period = today.slice(0, 7);
  if (p.meter.length) {
    out.push(`・還沒上傳電表 ${p.meter.length} 間：`, ...byBuilding(p.meter, who));
  }
  if (p.payment.length) {
    out.push(`・還沒匯款 ${p.payment.length} 筆：`, ...byBuilding(p.payment, (x) =>
      `${who(x)}${x.period !== period ? `（${roc(x.period)}）` : ''} ${(x.owed ?? 0).toLocaleString('zh-TW')}元`));
  }
  return out;
}

export interface DeferredItem extends PendingItem { status: string; deferred_until: string }

/** 延後繳名單：管理者自己標的，所以沒綁定 LINE 或暫停提醒的也列。只用在管理摘要。 */
export function formatDeferrals(xs: DeferredItem[], today: string): string[] {
  const line = (x: DeferredItem) =>
    `${who(x)}（${Number(x.period.slice(5, 7))}月，約定 ${monthDay(x.deferred_until)}）${x.status === 'draft' ? '' : ` ${(x.owed ?? 0).toLocaleString('zh-TW')}元`}`;
  const pick = (s: 'waiting' | 'due') => sortItems(xs.filter((x) => deferralState(x, today) === s)) as DeferredItem[];
  const due = pick('due'), waiting = pick('waiting');
  const out: string[] = [];
  if (due.length) out.push(`・約定日已到還沒繳 ${due.length} 筆：`, ...byBuilding(due, (x) => line(x as DeferredItem)));
  if (waiting.length) out.push(`・延後繳 ${waiting.length} 筆（約定日前不催繳）：`, ...byBuilding(waiting, (x) => line(x as DeferredItem)));
  return out;
}

/** 經常遲繳名單（只給管理者）。period 欄位不使用。 */
export function formatFrequentLate(xs: (PendingItem & { count: number })[]): string[] {
  if (!xs.length) return [];
  return [`・經常遲繳 ${xs.length} 間，建議先約好繳納日：`, ...byBuilding(sortItems(xs), (x) => `${who(x)}（近 6 個月 ${(x as PendingItem & { count: number }).count} 次）`)];
}

/** 補繳前月租金（剛確認收款的）。 */
export function formatSettled(xs: (PendingItem & { paidOn: string; hasProof: boolean; settled: boolean })[]): string[] {
  const label = (x: PendingItem) => {
    const s = x as PendingItem & { paidOn: string; hasProof: boolean; settled: boolean };
    return `${who(x)} ${Number(x.period.slice(5, 7))}月 ${(x.owed ?? 0).toLocaleString('zh-TW')}元（${monthDay(s.paidOn)} ${s.hasProof ? '匯款' : '確認收款'}）`;
  };
  const done = xs.filter((x) => x.settled), part = xs.filter((x) => !x.settled);
  return [
    ...(done.length ? [`・補繳完成 ${done.length} 筆：`, ...byBuilding(sortItems(done), label)] : []),
    ...(part.length ? [`・部分補繳 ${part.length} 筆（還沒繳清）：`, ...byBuilding(sortItems(part), label)] : []),
  ];
}
