'use client';
import { useFormStatus } from 'react-dom';

/** 送出按鈕：按下後立即顯示「處理中…」並停用，避免重複送出。 */
export function SubmitButton({ children, className = '', ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} disabled={pending || rest.disabled} aria-busy={pending} className={`${className} disabled:opacity-60`}>
      {pending ? '處理中…' : children}
    </button>
  );
}
