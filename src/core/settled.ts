/** 補繳前月租金：從「確認收款」紀錄整理出每一筆實際收到的錢（純函式）。 */
export interface ConfirmEvent { action: string; target: string; at: string; before: unknown; after: unknown }
export interface SettledBill { id: string; unit_id: string; period: string; kind: string; reminders_paused: boolean; deferred_until?: string | null }
export interface ProofRow { bill_id: string; submitted_at: string; confirmed_at: string | null; paid_on?: string | null }
/** paidOn＝匯款日；沒有上傳證明、管理者也沒填日期時用確認收款日，hasProof=false。settled＝這筆之後已繳清。 */
export interface Settled { billId: string; unitId: string; period: string; amount: number; paidOn: string; hasProof: boolean; confirmedAt: string; settled: boolean }

/** 確認收款時會同時寫入 payments.confirmed_at 與操作紀錄，兩者時間差在一分鐘內。 */
const SAME_ACTION_MS = 60_000;

export function settledPayments(events: ConfirmEvent[], bills: SettledBill[], proofs: ProofRow[], dateOf: (iso: string) => string, dateOfProof: (p: ProofRow) => string): Settled[] {
  const billById = new Map(bills.map((b) => [b.id, b]));
  const out: Settled[] = [];
  const add = (billId: string, at: string, amount: number, settled: boolean, bulk: boolean) => {
    const b = billById.get(billId);
    // 照舊方式收款、退租時由押金結清的帳單（暫停提醒）不是匯款補繳
    if (!b || amount <= 0 || b.kind === 'final' || (b.reminders_paused && !b.deferred_until)) return;
    const mine = proofs.filter((p) => p.bill_id === billId && p.confirmed_at && Math.abs(Date.parse(p.confirmed_at) - Date.parse(at)) <= SAME_ACTION_MS)
      .sort((x, y) => x.submitted_at.localeCompare(y.submitted_at));
    const proof = mine.at(-1);
    if (bulk && !proof) return; // 整月標為已收款又沒有證明：不知道哪一天收到
    const paidOn = proof ? dateOfProof(proof) : dateOf(at);
    if (paidOn.slice(0, 7) <= b.period) return; // 當月就匯款（只是比較晚核對），不是補繳
    out.push({ billId, unitId: b.unit_id, period: b.period, amount, paidOn, hasProof: !!proof, confirmedAt: at, settled });
  };
  for (const e of events) {
    if (e.action === 'bill.payment_confirmed') {
      const a = e.after as { received?: number; status?: string } | null;
      add(e.target, e.at, Number(a?.received ?? 0), a?.status === 'paid', false);
    } else if (e.action === 'bill.period_marked_paid' && Array.isArray(e.before)) {
      for (const b of e.before as { id: string; total: number; paid_amount: number }[]) add(b.id, e.at, b.total - b.paid_amount, true, true);
    }
  }
  return out.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.period.localeCompare(b.period));
}

/** 報表上的繳納狀態與未收金額（給房東看，不出現延後繳等內部標註）。 */
export function reportStatus(b: { status: string; period: string; total: number; paid_amount: number; reminders_paused: boolean; deferred_until?: string | null }, currentPeriod: string): { status: string; owed: number } {
  const owed = b.total - b.paid_amount;
  if (b.status === 'paid') return { status: '已繳', owed: 0 };
  if (b.reminders_paused && !b.deferred_until) return { status: '系統外收款', owed: 0 };
  if (b.status === 'submitted') return { status: '待核對', owed };
  if (b.status === 'partial') return b.period < currentPeriod && !b.deferred_until ? { status: '短繳（差額併入下月）', owed: 0 } : { status: '短繳', owed };
  return { status: b.status === 'draft' ? '未繳（電費未計）' : '未繳', owed };
}
