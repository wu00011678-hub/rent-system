import { notifyUrgentRepair } from '@/lib/digest';
import { tenantFromRequest } from '@/lib/tenant-context';

export const maxDuration = 30;
const REPAIR_CATEGORIES = ['水電', '冷氣', '熱水器', '洗衣機', '其他'] as const;
const err = (message: string, status = 400) => Response.json({ error: message }, { status });

/** 報修頁資料：房號與這間房的報修紀錄。 */
export async function GET(req: Request) {
  const ctx = await tenantFromRequest(req);
  if (ctx instanceof Response) return ctx;
  const { data: history } = await ctx.db.from('repairs').select('id, category, description, status, urgent, created_at, admin_note')
    .eq('unit_id', ctx.unit.id).order('created_at', { ascending: false }).limit(10);
  return Response.json({ building: ctx.unit.building.name, roomNo: ctx.unit.room_no, name: ctx.tenant.name, history: history ?? [] });
}

/** 新增報修（規格 4.6）：類別、描述、照片（最多 3 張）、是否緊急。 */
export async function POST(req: Request) {
  const ctx = await tenantFromRequest(req);
  if (ctx instanceof Response) return ctx;
  const { db, unit, tenant } = ctx;
  const form = await req.formData();
  const category = String(form.get('category') ?? '');
  const description = String(form.get('description') ?? '').trim().slice(0, 1000);
  const urgent = form.get('urgent') === '1';
  if (!(REPAIR_CATEGORIES as readonly string[]).includes(category)) return err('請選擇報修類別');
  if (!description) return err('請描述問題');
  const photos = form.getAll('photos').filter((p): p is File => p instanceof File && p.size > 0).slice(0, 3);
  if (photos.some((p) => p.size > 5 * 1024 * 1024 || !p.type.startsWith('image/'))) return err('照片須為 5MB 以內的圖片');

  const paths: string[] = [];
  for (const [i, p] of photos.entries()) {
    const path = `repairs/${unit.id}/${Date.now()}-${i}.jpg`;
    const up = await db.storage.from('meter-photos').upload(path, p, { contentType: p.type });
    if (up.error) return err('照片上傳失敗，請稍後再試', 500);
    paths.push(path);
  }
  const { data, error } = await db.from('repairs').insert({ unit_id: unit.id, category, description, photo_paths: paths, urgent }).select('id').single();
  if (error) return err('儲存失敗，請稍後再試', 500);
  await db.from('audit_log').insert({ actor: null, action: 'repair.created', target: data.id, after: { category, urgent, by_tenant: tenant.id } });
  if (urgent) await notifyUrgentRepair(db, { place: `${unit.building.name} ${unit.room_no}`, tenant: tenant.name, category, description });
  return Response.json({ ok: true, urgent });
}
