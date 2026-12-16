/** 「下載本月全部照片」的檔名：資料夾/棟名_房號_115年12月.jpg；同名時加 _2、_3。 */
export interface PhotoSource { folder: string; building: string; room_no: string; period: string; path: string }

const roc = (p: string) => `${Number(p.slice(0, 4)) - 1911}年${Number(p.slice(5, 7))}月`;
const safe = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '');

export function photoFileNames(xs: PhotoSource[]): string[] {
  const used = new Map<string, number>();
  return xs.map((x) => {
    const ext = (/\.([a-z0-9]+)$/i.exec(x.path)?.[1] ?? 'jpg').toLowerCase();
    const base = `${x.folder}/${safe(x.building)}_${safe(x.room_no)}_${roc(x.period)}`;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return `${base}${n > 1 ? `_${n}` : ''}.${ext}`;
  });
}
