'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * 手寫簽名板：手指或滑鼠簽名，輸出透明背景 PNG（data URL）。
 * 筆畫太少（例如只點一下）視為未簽。name 有值時會寫入同名隱藏欄位，供表單送出。
 */
export function SignaturePad({ name, onChange, height = 180 }: { name?: string; onChange?: (dataUrl: string) => void; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const points = useRef(0);
  const [value, setValue] = useState('');

  useEffect(() => {
    const c = canvas.current!;
    const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    c.width = c.clientWidth * ratio; c.height = height * ratio;
    const ctx = c.getContext('2d')!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111827';
  }, [height]);

  const pos = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const down = (e: React.PointerEvent) => {
    e.preventDefault(); canvas.current!.setPointerCapture(e.pointerId); drawing.current = true;
    const ctx = canvas.current!.getContext('2d')!; const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = canvas.current!.getContext('2d')!; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); points.current++;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const url = points.current >= 15 ? canvas.current!.toDataURL('image/png') : '';
    setValue(url); onChange?.(url);
  };
  const clear = () => {
    const c = canvas.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    points.current = 0; setValue(''); onChange?.('');
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white">
        <canvas ref={canvas} style={{ height, touchAction: 'none' }} className="block w-full"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} />
        {!value && <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm text-slate-400">請在框內用手指簽上全名</span>}
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className={value ? 'text-emerald-700' : 'text-slate-500'}>{value ? '✓ 已簽名' : '尚未簽名'}</span>
        <button type="button" onClick={clear} className="rounded-lg border border-slate-300 px-3 py-1">清除重簽</button>
      </div>
      {name && <input type="hidden" name={name} value={value} />}
    </div>
  );
}
