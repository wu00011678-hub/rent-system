import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { buildMonthlyWorkbook, EXPORT_HEADERS } from './export';

describe('.xlsx 月度明細匯出', () => {
  it('每棟一個工作表，標題、欄位順序、表尾公式', async () => {
    const row = { label: '1B王小明', startDate: '114/08/20', endDate: '115/08/19', rent: 5300, prev: 9200, curr: 9490,
      electricity: 1450, carryOver: 0, total: 6750, note: '', subsidy: false };
    const buf = await buildMonthlyWorkbook('115年10月', [
      { building: '仁和路', rows: [row, { ...row, label: '2A陳小華', rent: 8500, total: 9950 }] },
      { building: '中山路', rows: [] },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['仁和路', '中山路']);
    const ws = wb.getWorksheet('仁和路')!;
    expect(ws.getCell('A1').value).toBe('115年10月仁和路租金明細');
    expect((ws.getRow(2).values as unknown[]).slice(1)).toEqual(EXPORT_HEADERS);
    expect(ws.getCell('A5').value).toBe('租金總額');
    expect((ws.getCell('D5').value as { formula: string }).formula).toBe('SUM(D3:D4)');
    expect((ws.getCell('I6').value as { formula: string }).formula).toBe('SUM(I3:I4)');
  });
});
