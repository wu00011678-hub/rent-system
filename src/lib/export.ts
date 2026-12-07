import ExcelJS from 'exceljs';

export interface ExportRow {
  label: string; startDate: string; endDate: string; rent: number | null;
  prev: number | null; curr: number | null; electricity: number | null; carryOver: number | null;
  total: number | null; note: string; subsidy: boolean;
}
export interface ExportSheet { building: string; rows: ExportRow[] }

export const EXPORT_HEADERS = ['姓名', '合約開始日', '合約到期日', '租金', '上期使用電(度)', '這期使用電(度)', '電費總結', '上次未繳費用', '租金+電費總結', '備註', '租屋補助'];

/**
 * 月度明細（規格 4.8）：每棟一個工作表，標題「115年10月仁和路租金明細」，
 * 欄位順序與現有表格一致，表尾「租金總額」「繳納總額」用公式。
 */
export async function buildMonthlyWorkbook(rocLabel: string, sheets: ExportSheet[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.building);
    ws.mergeCells(1, 1, 1, EXPORT_HEADERS.length);
    ws.getCell(1, 1).value = `${rocLabel}${s.building}租金明細`;
    ws.getCell(1, 1).font = { bold: true, size: 14 };
    ws.getCell(1, 1).alignment = { horizontal: 'center' };
    ws.addRow(EXPORT_HEADERS).font = { bold: true };
    const first = 3;
    for (const r of s.rows) {
      ws.addRow([r.label, r.startDate, r.endDate, r.rent, r.prev, r.curr, r.electricity, r.carryOver, r.total, r.note, r.subsidy ? '有' : '無']);
    }
    const last = first + s.rows.length - 1;
    const sum = (col: string) => (s.rows.length ? { formula: `SUM(${col}${first}:${col}${last})` } : 0);
    ws.addRow(['租金總額', null, null, sum('D')]).font = { bold: true };
    ws.addRow(['繳納總額', null, null, null, null, null, null, null, sum('I')]).font = { bold: true };
    ws.columns.forEach((c, i) => { c.width = i === 0 ? 16 : i === 9 ? 28 : 13; });
    for (const col of [4, 7, 8, 9]) ws.getColumn(col).numFmt = '#,##0';
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
