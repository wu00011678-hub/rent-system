/** 換頁時立即顯示的載入畫面 */
export default function Loading() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="載入中">
      <div className="h-10 w-48 animate-pulse rounded-lg bg-white" />
      <div className="h-28 animate-pulse rounded-2xl bg-white" />
      <div className="h-28 animate-pulse rounded-2xl bg-white" />
    </div>
  );
}
