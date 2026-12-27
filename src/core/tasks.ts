/** 管理員提醒事項的日期計算與 LINE 訊息。純函式。日期一律 ISO（YYYY-MM-DD，台北）。 */
export type RepeatRule = 'none' | 'weekly' | 'monthly';
export interface AdminTask {
  id: string; title: string; repeat_rule: RepeatRule; month_day: number;
  due_on: string; remind_on: string; done_at: string | null;
}

export const TASK_TITLE_MAX = 60;
/** 一則訊息最多列幾項（LINE Flex 訊息大小有上限）。 */
export const TASKS_PER_MESSAGE = 10;

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export function isIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;
}

/** 下個月的 day 日；該月沒有這天（例如 2 月 31 日）就用月底。 */
function nextMonth(iso: string, day: number): string {
  const [y, m] = iso.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m 是 1 起算，等於 JS 的下個月
  return new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10);
}

/** 完成這一次之後，下一次的日期（一定在今天之後）；不重複則為 null。 */
export function nextDue(t: Pick<AdminTask, 'repeat_rule' | 'month_day' | 'due_on'>, today: string): string | null {
  if (t.repeat_rule === 'none') return null;
  let d = t.due_on;
  do d = t.repeat_rule === 'weekly' ? addDays(d, 7) : nextMonth(d, t.month_day); while (d <= today);
  return d;
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const weekday = (iso: string) => WEEK[new Date(`${iso}T00:00:00Z`).getUTCDay()];
/** 1/25（一） */
export function shortDate(iso: string): string {
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}（${weekday(iso)}）`;
}
export function repeatText(t: Pick<AdminTask, 'repeat_rule' | 'month_day' | 'due_on'>): string {
  return t.repeat_rule === 'monthly' ? `每月 ${t.month_day} 日` : t.repeat_rule === 'weekly' ? `每週${weekday(t.due_on)}` : '只提醒一次';
}

export type TaskAction = 'done' | 'later';
/** 按鈕資料帶這一次的日期，避免按到舊訊息時把下一次也標成完成。 */
export const taskPostback = (t: Pick<AdminTask, 'id' | 'due_on'>, a: TaskAction) => `task=${t.id}&due=${t.due_on}&a=${a}`;
export function parseTaskPostback(data: string): { id: string; due: string; action: TaskAction } | null {
  const p = new URLSearchParams(data);
  const id = p.get('task') ?? '', due = p.get('due') ?? '', a = p.get('a');
  if (!/^[0-9a-f-]{36}$/i.test(id) || !isIsoDate(due) || (a !== 'done' && a !== 'later')) return null;
  return { id, due, action: a };
}

/** 提醒訊息：每個事項各有「已完成」「延後一天」兩個按鈕（Flex，按鈕會一直留在訊息上）。 */
export function taskMessage(tasks: AdminTask[], heading: string): Record<string, unknown> {
  const shown = tasks.slice(0, TASKS_PER_MESSAGE);
  const button = (t: AdminTask, a: TaskAction, label: string, style: string) => ({
    type: 'button', style, height: 'sm', flex: 1, ...(style === 'primary' ? { color: '#1F3A5F' } : {}),
    action: { type: 'postback', label, data: taskPostback(t, a), displayText: `${label}：${t.title}` },
  });
  const contents: unknown[] = [{ type: 'text', text: heading, weight: 'bold', size: 'lg' }];
  for (const t of shown) {
    contents.push({ type: 'separator', margin: 'lg' }, {
      type: 'box', layout: 'vertical', margin: 'lg', spacing: 'sm', contents: [
        { type: 'text', text: t.title, wrap: true, weight: 'bold' },
        { type: 'text', text: `${shortDate(t.due_on)}・${repeatText(t)}`, size: 'sm', color: '#64748B' },
        { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [button(t, 'done', '已完成', 'primary'), button(t, 'later', '延後一天', 'secondary')] },
      ],
    });
  }
  if (tasks.length > shown.length) contents.push({ type: 'text', text: `還有 ${tasks.length - shown.length} 項，請到後台「提醒事項」查看。`, wrap: true, size: 'sm', margin: 'lg' });
  return {
    type: 'flex', altText: `${heading}：${shown.map((t) => t.title).join('、')}`.slice(0, 300),
    contents: { type: 'bubble', body: { type: 'box', layout: 'vertical', contents } },
  };
}
