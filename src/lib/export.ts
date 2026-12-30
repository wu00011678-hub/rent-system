import ExcelJS from 'exceljs';

export interface ExportRow {
  label: string; startDate: string; endDate: string; rent: number | null;
  prev: number | null; curr: number | null; electricity: number | null; carryOver: number | null;
  total: number | null; status: string; owed: number | null; note: string; subsidy: boolean;
}
/** 之前月份、實際在這個月收到的租金。 */
export interface BackPayRow { label: string; month: string; amount: number; paidOn: string; note: string }
/** 之前月份、到列印當天還沒繳清的租金。 */
export interface ArrearsRow { label: string; month: string; owed: number | null }
export interface ExportSheet { building: string; rows: ExportRow[]; backPay?: BackPayRow[]; arrears?: ArrearsRow[] }

export const EXPORT_HEADERS = ['姓名', '合約開始日', '合約到期日', '租金', '上期使用電(度)', '這期使用電(度)', '電費總結', '上次未繳費用', '租金+電費總結', '繳納狀態', '未收金額', '備註', '租屋補助'];

/**
 * 月度明細（規格 4.8）：每棟一個工作表，標題「115年10月仁和路租金明細」，
 * 欄位順序與現有表格一致，表尾「租金總額」「繳納總額」用公式。
 * 表格下方另列「補繳前月租金」與「前月尚未繳清」，各自小計，不加進本月總額。A4 橫式、一頁寬。
 */
export async function buildMonthlyWorkbook(rocLabel: string, sheets: ExportSheet[], printedOn: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.building);
    ws.mergeCells(1, 1, 1, EXPORT_HEADERS.length);
    ws.getCell(1, 1).value = `${rocLabel}${s.building}租金明細`;
    ws.getCell(1, 1).font = { bold: true, size: 14 };
    ws.getCell(1, 1).alignment = { horizontal: 'center' };
    /** 格線、標題列底色與換行（列印用）。 */
    const grid = (from: number, to: number, cols: number) => {
      const line = { style: 'thin' as const, color: { argb: 'FF999999' } };
      for (let r = from; r <= to; r++) for (let c = 1; c <= cols; c++) {
        const cell = ws.getCell(r, c);
        cell.border = { top: line, bottom: line, left: line, right: line };
        if (r === from) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EDF5' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        } else cell.alignment = { vertical: 'middle', wrapText: typeof cell.value === 'string' };
      }
    };
    ws.addRow(EXPORT_HEADERS).font = { bold: true };
    ws.getRow(2).height = 32;
    const first = 3;
    for (const r of s.rows) {
      ws.addRow([r.label, r.startDate, r.endDate, r.rent, r.prev, r.curr, r.electricity, r.carryOver, r.total, r.status, r.owed, r.note, r.subsidy ? '有' : '無']);
    }
    const last = first + s.rows.length - 1;
    const sum = (col: string) => (s.rows.length ? { formula: `SUM(${col}${first}:${col}${last})` } : 0);
    ws.addRow(['租金總額', null, null, sum('D')]).font = { bold: true };
    ws.addRow(['繳納總額', null, null, null, null, null, null, null, sum('I'), null, sum('K')]).font = { bold: true };
    s.rows.forEach((r, i) => { if (r.owed) for (const c of ['J', 'K']) ws.getCell(`${c}${first + i}`).font = { bold: true, color: { argb: 'FFC00000' } }; });

    const block = (title: string, headers: string[], rows: (string | number | null)[][]) => {
      if (!rows.length) return;
      ws.addRow([]);
      ws.addRow([title]).font = { bold: true, size: 12 };
      ws.addRow(headers).font = { bold: true };
      const from = ws.rowCount + 1;
      for (const r of rows) ws.addRow(r).getCell(3).numFmt = '#,##0';
      const total = ws.addRow(['小計', null, { formula: `SUM(C${from}:C${ws.rowCount})` }]);
      total.font = { bold: true }; total.getCell(3).numFmt = '#,##0';
      grid(from - 1, ws.rowCount, headers.length);
    };
    block('本月補繳前月租金（已收到，不含在上面的總額）', ['姓名', '補繳月份', '金額', '匯款日期', '說明'], (s.backPay ?? []).map((r) => [r.label, r.month, r.amount, r.paidOn, r.note]));
    block('前月尚未繳清（不含在上面的總額）', ['姓名', '未繳月份', '未收金額', '說明'], (s.arrears ?? []).map((r) => [r.label, r.month, r.owed, r.owed == null ? '電費未計，金額待確認' : '']));
    ws.addRow([]);
    ws.addRow([`列印日期 ${printedOn}。「未繳」是到這一天為止還沒收到；之後補繳的，會列在實際收到那個月報表的「補繳前月租金」。`]).font = { italic: true, size: 10 };
    ws.columns.forEach((c, i) => { c.width = [16, 11, 11, 11, 11, 11, 10, 11, 12, 14, 11, 20, 7][i] ?? 11; });
    for (const col of [4, 7, 8, 9, 11]) for (let r = first; r <= last + 2; r++) ws.getCell(r, col).numFmt = '#,##0';
    ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };
    grid(2, last + 2, EXPORT_HEADERS.length);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
