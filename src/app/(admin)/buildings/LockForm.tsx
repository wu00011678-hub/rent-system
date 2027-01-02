'use client';
import { startTransition, useState, type ReactNode } from 'react';
import { SubmitButton } from '@/app/SubmitButton';

/** 儲存後欄位變灰鎖住、按鈕變成「更改」；按「更改」才能再編輯。已有資料的表單一打開就是鎖住的。 */
export function LockForm({ action, owner, saved, saveLabel, confirmLabel, className, buttonClassName, children }: {
  action: (form: FormData) => Promise<void>;
  owner: boolean;
  saved: boolean;
  saveLabel: string;
  confirmLabel?: string;
  className: string;
  buttonClassName: string;
  children: ReactNode;
}) {
  const [locked, setLocked] = useState(owner && saved);
  const save = async (form: FormData) => {
    await action(form); // 失敗會丟出錯誤，不會鎖住
    startTransition(() => setLocked(true));
  };
  const button = locked
    ? <button key="edit" type="button" onClick={() => setLocked(false)} className={buttonClassName}>更改</button>
    : <SubmitButton key="save" className={buttonClassName}>{saveLabel}</SubmitButton>;
  return (
    <form action={save} className={className}>
      {/* contents：不影響原本的排版 */}
      <fieldset disabled={locked} className={`contents ${locked ? '[&_input]:cursor-not-allowed [&_input:disabled]:bg-slate-200 [&_input]:text-slate-500' : ''}`}>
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
      ) : button)}
    </form>
  );
}
