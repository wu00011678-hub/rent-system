import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { buildMonthlyWorkbook, EXPORT_HEADERS } from './export';

describe('.xlsx 月度明細匯出', () => {
  it('每棟一個工作表，標題、欄位順序、表尾公式', async () => {
    const row = { label: '1B王小明', startDate: '114/08/20', endDate: '115/08/19', rent: 5300, prev: 9200, curr: 9490,
      electricity: 1450, carryOver: 0, total: 6750, status: '已繳', owed: 0, note: '', subsidy: false };
    const buf = await buildMonthlyWorkbook('115年10月', [
      { building: '仁和路', rows: [row, { ...row, label: '2A陳小華', rent: 8500, total: 9950, status: '未繳', owed: 9950 }],
        backPay: [{ label: '1B王小明', month: '115年9月', amount: 6000, paidOn: '115/10/08', note: '已繳清' }],
        arrears: [{ label: '2A陳小華', month: '115年9月', owed: 7000 }] },
      { building: '中山路', rows: [] },
    ], '115/11/05');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['仁和路', '中山路']);
    const ws = wb.getWorksheet('仁和路')!;
    expect(ws.getCell('A1').value).toBe('115年10月仁和路租金明細');
    expect((ws.getRow(2).values as unknown[]).slice(1)).toEqual(EXPORT_HEADERS);
    expect(ws.getCell('A5').value).toBe('租金總額');
    expect((ws.getCell('D5').value as { formula: string }).formula).toBe('SUM(D3:D4)');
    expect((ws.getCell('I6').value as { formula: string }).formula).toBe('SUM(I3:I4)');
    expect((ws.getCell('K6').value as { formula: string }).formula).toBe('SUM(K3:K4)');
    const text = (r: number) => (ws.getRow(r).values as unknown[]).slice(1).join('|');
    expect(text(10)).toBe('1B王小明|115年9月|6000|115/10/08|已繳清');
    expect((ws.getCell('C11').value as { formula: string }).formula).toBe('SUM(C10:C10)');
    expect(text(15)).toContain('2A陳小華|115年9月|7000');
    expect(text(18)).toContain('列印日期 115/11/05');
  });
});
