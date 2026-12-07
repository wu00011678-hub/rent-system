/**
 * 把 data/seed.json（由 import_xlsx.py 產生）寫入 Supabase。
 * 預設只預覽；確認後加 --apply 才寫入。可重複執行，不會產生重複資料（規格第 8 節）。
 *
 *   npm run db:seed              # 預覽
 *   npm run db:seed -- --apply   # 寫入
 *
 * 需要 .env.local 的 NEXT_PUBLIC_SUPABASE_URL 與 SUPABASE_SERVICE_ROLE_KEY。
 */
import { readFileSync, existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { calcBill } from '../src/core/billing';

interface Seed {
  buildings: { name: string; address_keyword: string }[];
  units: { building: string; room_no: string; type: 'room' | 'shop'; base_rent: number; status: 'occupied' | 'vacant' }[];
  tenants: { building: string; room_no: string; name: string; is_primary_contact: boolean; is_manager_resident: boolean; has_subsidy: boolean }[];
  leases: { building: string; room_no: string; start_date: string | null; end_date: string | null; rent: number }[];
  bills: { building: string; room_no: string; period: string; rent: number; prev_reading: number | null; curr_reading: number | null;
    carry_over: number; sheet_total: number; note: string; vacant: boolean; is_shop: boolean }[];
}

function loadEnv(file: string) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^['"]|['"]$/g, '');
  }
}

async function main() {
  loadEnv('.env.local');
  const apply = process.argv.includes('--apply');
  const seedPath = process.argv.find((a) => a.endsWith('.json')) ?? 'data/seed.json';
  const seed: Seed = JSON.parse(readFileSync(seedPath, 'utf8'));

  // ── 預覽與驗證 ──
  const key = (b: string, r: string) => `${b}|${r}`;
  const issues: string[] = [];
  for (const b of seed.bills) {
    if (b.vacant) continue;
    const r = calcBill({ rent: b.rent, prevReading: b.prev_reading, currReading: b.curr_reading, carryOver: b.carry_over, isShop: b.is_shop });
    if (r.total !== b.sheet_total) issues.push(`${b.building} ${b.room_no}：計算 ${r.total}，Excel ${b.sheet_total}（${b.note || '無備註'}）`);
  }
  console.log(`棟別 ${seed.buildings.length}｜房間 ${seed.units.length}｜租客 ${seed.tenants.length}｜合約 ${seed.leases.length}｜帳單 ${seed.bills.filter((b) => !b.vacant).length}`);
  console.log(issues.length ? `與 Excel 不一致 ${issues.length} 筆：\n  ${issues.join('\n  ')}` : '帳單金額全部與 Excel 一致');
  if (!apply) { console.log('\n（預覽模式，未寫入。確認無誤後執行 npm run db:seed -- --apply）'); return; }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, sk = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !sk) throw new Error('請在 .env.local 設定 NEXT_PUBLIC_SUPABASE_URL 與 SUPABASE_SERVICE_ROLE_KEY');
  const db = createClient(url, sk, { auth: { persistSession: false } });
  const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
    if (r.error) throw new Error(`${what}：${r.error.message}`);
    return r.data as T;
  };

  // 棟別：以名稱為唯一鍵；不覆蓋已填的收款帳戶
  const buildings = must(await db.from('buildings').upsert(seed.buildings, { onConflict: 'name', ignoreDuplicates: false }).select('id, name'), '棟別');
  const bid = new Map(buildings.map((b: { id: string; name: string }) => [b.name, b.id]));

  // 房間：以 (棟別, 房號) 為唯一鍵
  const units = must(await db.from('units').upsert(
    seed.units.map((u) => ({ building_id: bid.get(u.building), room_no: u.room_no, type: u.type, base_rent: u.base_rent, status: u.status })),
    { onConflict: 'building_id,room_no' }).select('id, building_id, room_no'), '房間');
  const nameOf = new Map([...bid].map(([n, id]) => [id, n]));
  const uid = new Map(units.map((u: { id: string; building_id: string; room_no: string }) => [key(nameOf.get(u.building_id)!, u.room_no), u.id]));

  // 租客：同房同名視為同一人；已存在者不動（保留管理員已填的手機後四碼與 LINE 綁定）
  const existingT = must(await db.from('tenants').select('unit_id, name'), '讀取租客') as { unit_id: string; name: string }[];
  const haveT = new Set(existingT.map((t) => `${t.unit_id}|${t.name}`));
  const newTenants = seed.tenants
    .map((t) => ({ unit_id: uid.get(key(t.building, t.room_no))!, name: t.name, is_primary_contact: t.is_primary_contact,
      is_manager_resident: t.is_manager_resident, has_subsidy: t.has_subsidy }))
    .filter((t) => !haveT.has(`${t.unit_id}|${t.name}`));
  if (newTenants.length) must(await db.from('tenants').insert(newTenants).select('id'), '租客');

  // 合約：同房、同起訖日視為同一份
  const existingL = must(await db.from('leases').select('unit_id, start_date, end_date'), '讀取合約') as { unit_id: string; start_date: string | null; end_date: string | null }[];
  const haveL = new Set(existingL.map((l) => `${l.unit_id}|${l.start_date}|${l.end_date}`));
  const newLeases = seed.leases
    .map((l) => ({ unit_id: uid.get(key(l.building, l.room_no))!, start_date: l.start_date, end_date: l.end_date, rent: l.rent }))
    .filter((l) => !haveL.has(`${l.unit_id}|${l.start_date}|${l.end_date}`));
  if (newLeases.length) must(await db.from('leases').insert(newLeases).select('id'), '合約');

  // 帳單：以 (房間, 月份) 為唯一鍵；已存在者不覆蓋（避免蓋掉已核對的收款）
  const bills = seed.bills.filter((b) => !b.vacant).map((b) => {
    const r = calcBill({ rent: b.rent, prevReading: b.prev_reading, currReading: b.curr_reading, carryOver: b.carry_over, isShop: b.is_shop });
    return {
      unit_id: uid.get(key(b.building, b.room_no))!, period: b.period, rent: b.rent,
      prev_reading: b.prev_reading, curr_reading: b.curr_reading, kwh: b.is_shop ? null : r.kwh, rate: b.is_shop ? null : 5,
      electricity: r.electricity, carry_over: b.carry_over, total: r.total,
      status: r.complete ? 'issued' : 'draft', note: b.note || null,
    };
  });
  must(await db.from('bills').upsert(bills, { onConflict: 'unit_id,period', ignoreDuplicates: true }).select('id'), '帳單');

  console.log(`\n已寫入：新增租客 ${newTenants.length}、新增合約 ${newLeases.length}；棟別、房間、帳單已同步。`);
  console.log('下一步：到後台「租客」頁補上手機後四碼，「棟別」頁填收款帳戶。');
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
