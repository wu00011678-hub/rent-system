/** 檢查 Supabase 金鑰格式：從後台複製到遮罩值（••••）時會無法連線。 */
export function supabaseKeyProblem(key: string | undefined): string | null {
  if (!key) return '未設定';
  if (/[^\x21-\x7e]/.test(key)) return '含有非英數字元（可能複製到遮罩的 •••• 值）';
  if (key.startsWith('eyJ') && key.split('.').length !== 3) return 'JWT 格式不完整';
  return null;
}
