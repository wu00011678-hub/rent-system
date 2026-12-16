import { requireAdmin } from '@/lib/auth';
import { isPeriod } from '@/lib/format';
import { photoFileNames, type PhotoSource } from '@/lib/photo-names';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

type Unit = { room_no: string; building_id: string; buildings: { name: string } };

/**
 * 某月份（可指定某一棟）全部電表照片與匯款證明的清單（檔名＋10 分鐘有效的下載網址）。
 * 瀏覽器端逐張下載後打包成 zip（照片不經過伺服器，避免 Vercel 回應大小上限）。
 * 電表同月重複上傳只取最新一張（與帳單採用的度數一致）；匯款證明全部保留。
 */
export async function GET(req: Request) {
  await requireAdmin();
  const q = new URL(req.url).searchParams;
  const period = q.get('period') ?? '';
  const building = q.get('building'); // 指定棟（buildings.id）；空白＝全部
  if (!isPeriod(period)) return Response.json({ error: '月份格式為 YYYY-MM' }, { status: 400 });
  const db = createAdminClient();
  const [meters, pays] = await Promise.all([
    db.from('meter_readings').select('unit_id, meter_type, photo_path, submitted_at, units(room_no, building_id, buildings(name))')
      .eq('period', period).not('photo_path', 'is', null).order('submitted_at', { ascending: false }),
    db.from('payments').select('proof_path, submitted_at, bills!inner(period, units(room_no, building_id, buildings(name)))')
      .eq('bills.period', period).not('proof_path', 'is', null).order('submitted_at'),
  ]);
  if (meters.error || pays.error) return Response.json({ error: (meters.error ?? pays.error)!.message }, { status: 500 });

  const seen = new Set<string>();
  const meterSrc: PhotoSource[] = [];
  for (const m of (meters.data ?? []) as unknown as { unit_id: string; meter_type: string; photo_path: string; units: Unit }[]) {
    if (building && m.units.building_id !== building) continue;
    const key = `${m.unit_id}/${m.meter_type}`;
    if (seen.has(key)) continue; // 已有較新的一張
    seen.add(key);
    meterSrc.push({ folder: m.meter_type === 'water' ? '水表照片' : '電表照片', building: m.units.buildings.name, room_no: m.units.room_no, period, path: m.photo_path });
  }
  const paySrc: PhotoSource[] = ((pays.data ?? []) as unknown as { proof_path: string; bills: { units: Unit } }[])
    .filter((p) => !building || p.bills.units.building_id === building)
    .map((p) => ({ folder: '匯款證明', building: p.bills.units.buildings.name, room_no: p.bills.units.room_no, period, path: p.proof_path }));

  const sign = async (bucket: string, xs: PhotoSource[]) => {
    if (!xs.length) return new Map<string, string>();
    const { data } = await db.storage.from(bucket).createSignedUrls(xs.map((x) => x.path), 600);
    return new Map((data ?? []).filter((s) => s.path && s.signedUrl).map((s) => [s.path!, s.signedUrl]));
  };
  const [mUrls, pUrls] = await Promise.all([sign('meter-photos', meterSrc), sign('payment-proofs', paySrc)]);
  const all = [...meterSrc, ...paySrc];
  const names = photoFileNames(all);
  const files = all.map((x, i) => ({ name: names[i]!, url: (x.folder === '匯款證明' ? pUrls : mUrls).get(x.path) }))
    .filter((f): f is { name: string; url: string } => !!f.url);
  return Response.json({ files }, { headers: { 'Cache-Control': 'no-store' } });
}
