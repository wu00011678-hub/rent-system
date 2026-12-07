import { ResetForm } from './ResetForm';

export default function ResetPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-bold text-navy-800">設定新密碼</h1>
      <ResetForm />
    </main>
  );
}
