'use client';
import { createContext, startTransition, useContext, useState, type ReactNode } from 'react';
import { SubmitButton } from '@/app/SubmitButton';

const LOCKED_CLASS = '[&_:is(input,select)]:cursor-not-allowed [&_:is(input,select):disabled]:bg-slate-200 [&_:is(input,select)]:text-slate-500';

/**
 * 儲存成功後呼叫 onSaved；失敗（丟出錯誤或導回帶 err= 的網址）不呼叫。
 * 伺服器動作以 redirect() 結束時，await 會丟出 NEXT_REDIRECT，必須再丟回去讓 Next 完成導頁。
 */
async function runSave(action: (form: FormData) => Promise<void>, form: FormData, onSaved: () => void) {
  try {
    await action(form);
  } catch (e) {
    const digest = String((e as { digest?: unknown } | null)?.digest ?? '');
    if (digest.startsWith('NEXT_REDIRECT') && !/[?&]err=/.test(digest)) startTransition(onSaved);
    throw e;
  }
  startTransition(onSaved);
}

/** 已存過資料的表單：欄位變灰鎖住、按鈕是「更改」；按「更改」才能再編輯，儲存後又鎖回去。還沒有資料時可直接輸入。 */
export function LockForm({ action, owner = true, saved, saveLabel, confirmLabel, className, buttonClassName, buttonBoxClassName, after, children }: {
  action: (form: FormData) => Promise<void>;
  owner?: boolean;
  saved: boolean;
  saveLabel: string;
  confirmLabel?: string;
  className: string;
  buttonClassName: string;
  /** 按鈕外層（例如格線排版要佔滿一列） */
  buttonBoxClassName?: string;
  /** 放在按鈕後面的說明 */
  after?: ReactNode;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const locked = owner && saved && !editing;
  const button = locked
    ? <button key="edit" type="button" onClick={() => setEditing(true)} className={buttonClassName}>更改</button>
    : <SubmitButton key="save" className={buttonClassName}>{saveLabel}</SubmitButton>;
  return (
    <form action={(form) => runSave(action, form, () => setEditing(false))} className={className}>
      {/* contents：不影響原本的排版 */}
      <fieldset disabled={locked} className={`contents ${locked ? LOCKED_CLASS : ''}`}>
        {children}
      </fieldset>
      {owner && (confirmLabel ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {locked ? <span className="text-sm text-slate-500">已儲存並鎖定，要修改請按「更改」。</span> : (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirm" value="yes" required className="size-5" />
              {confirmLabel}
            </label>
          )}
          {button}
        </div>
      ) : buttonBoxClassName ? <div className={buttonBoxClassName}>{button}</div> : button)}
      {after}
    </form>
  );
}

const ListLock = createContext({ editing: false, edit: () => {} });

/** 一張表單有很多格（電表整棟）：已有數字的格子鎖住，空白的格子照常輸入；按「更改」整張解鎖。 */
export function LockListForm({ action, className, children }: { action: (form: FormData) => Promise<void>; className: string; children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  return (
    <ListLock.Provider value={{ editing, edit: () => setEditing(true) }}>
      <form action={(form) => runSave(action, form, () => setEditing(false))} className={className}>{children}</form>
    </ListLock.Provider>
  );
}

export function LockListInput({ className = '', ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  const { editing } = useContext(ListLock);
  const locked = !editing && String(rest.defaultValue ?? '') !== '';
  return <input {...rest} disabled={locked} className={`${className} disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500`} />;
}

export function LockListButtons({ hasSaved, hasBlank, saveLabel }: { hasSaved: boolean; hasBlank: boolean; saveLabel: string }) {
  const { editing, edit } = useContext(ListLock);
  return (
    <div className="flex gap-2">
      {hasSaved && !editing && <button type="button" onClick={edit} className="rounded-lg border border-navy-700 bg-white px-4 py-2 text-navy-700">更改</button>}
      {(editing || hasBlank || !hasSaved) && <SubmitButton className="rounded-lg bg-navy-700 px-4 py-2 text-white">{saveLabel}</SubmitButton>}
    </div>
  );
}
