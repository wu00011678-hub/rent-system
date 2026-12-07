"""把「115年10月租金明細」Excel 轉成可匯入資料庫的 seed.json，並產出驗證報告與待補手機清單。
用法: python3 scripts/import_xlsx.py data/source.xlsx
"""
import json, re, sys, datetime, csv
from openpyxl import load_workbook

SRC = sys.argv[1] if len(sys.argv) > 1 else "data/source.xlsx"
RATE = 5
EXCEL_EPOCH = datetime.date(1899, 12, 30)

def to_iso(v):
    if v in (None, ""): return None
    if isinstance(v, datetime.datetime): return v.date().isoformat()
    if isinstance(v, (int, float)): return (EXCEL_EPOCH + datetime.timedelta(days=int(v))).isoformat()
    m = re.match(r"^\s*(\d{2,4})[/.-](\d{1,2})[/.-](\d{1,2})\s*$", str(v))
    if m: return f"{int(m[1]) + 1911}-{int(m[2]):02d}-{int(m[3]):02d}"
    raise ValueError(f"無法解析日期: {v!r}")

def num(v):
    return 0 if v in (None, "") else (int(v) if float(v).is_integer() else float(v))

wb = load_workbook(SRC, data_only=True)
buildings, units, tenants, leases, bills, issues = [], [], [], [], [], []

for ws in wb.worksheets:
    b = ws.title
    buildings.append({"name": b, "address_keyword": b})
    rows = list(ws.iter_rows(values_only=True))
    hdr = next(i for i, r in enumerate(rows) if r[0] == "姓名")
    for r in rows[hdr + 1:]:
        label = r[0]
        if label is None or str(label).startswith(("租金總額", "備註")): 
            if label and str(label).startswith("租金總額"): break
            continue
        label = str(label).strip()
        start, end, rent, prev, curr, elec, carry, total, note, subsidy = (r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10])
        m = re.match(r"^(\d+[A-Za-z]?)(.*)$", label)
        if m: room, rest = m[1].upper(), m[2].strip()
        else: room, rest = "店面", label          # 「白棨元」：店面
        is_shop = room == "店面"
        manager = "(管)" in rest
        names = [n.strip() for n in rest.replace("(管)", "").split("/") if n.strip()]
        vacant = (not names) and num(rent) == 0
        units.append({"building": b, "room_no": room, "type": "shop" if is_shop else "room", "base_rent": num(rent), "status": "vacant" if vacant else "occupied"})
        if not vacant:
            for k, n in enumerate(names):
                tenants.append({"building": b, "room_no": room, "name": n, "is_primary_contact": k == 0,
                                "is_manager_resident": manager, "has_subsidy": str(subsidy).strip() == "有", "phone_last4": None})
            if start or end:
                leases.append({"building": b, "room_no": room, "start_date": to_iso(start), "end_date": to_iso(end), "rent": num(rent)})
        bills.append({"building": b, "room_no": room, "period": "2026-10", "rent": num(rent), "prev_reading": None if is_shop else num(prev),
                      "curr_reading": None if is_shop else num(curr), "sheet_electricity": num(elec), "carry_over": num(carry),
                      "sheet_total": num(total), "note": note or "", "vacant": vacant, "is_shop": is_shop})
        # 驗證 1：電費 = 度數差 × 5
        if not is_shop and prev is not None and curr is not None:
            calc = (num(curr) - num(prev)) * RATE
            if calc != num(elec): issues.append(f"[電費不符] {b} {room}: 計算 {calc} vs 表上 {num(elec)}")
            # 驗證 2：總額 = 租金 + 電費 + 前期結轉
            if num(rent) + calc + num(carry) != num(total):
                issues.append(f"[總額不符] {b} {room}: 計算 {num(rent)+calc+num(carry)} vs 表上 {num(total)}（備註：{note or '無'}）")

seed = {"buildings": buildings, "units": units, "tenants": tenants, "leases": leases, "bills": bills}
json.dump(seed, open("data/seed.json", "w"), ensure_ascii=False, indent=1)
with open("data/pending_phone.csv", "w", newline="", encoding="utf-8-sig") as f:
    w = csv.writer(f); w.writerow(["棟別", "房號", "姓名", "手機後四碼（請補）"])
    for t in tenants: w.writerow([t["building"], t["room_no"], t["name"], ""])

print(f"棟別 {len(buildings)}｜房間 {len(units)}（空房 {sum(u['status']=='vacant' for u in units)}，店面 {sum(u['type']=='shop' for u in units)}）｜租客 {len(tenants)}｜合約 {len(leases)}｜帳單 {len(bills)}")
print("驗證問題：" + ("無" if not issues else ""))
for i in issues: print(" ", i)
