import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { contractBody } from '@/core/lease-template';
import { buildRenewalPdf } from './renewal-pdf';

// 1x1 透明 PNG
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

describe('續約書 PDF', () => {
  it('產生含中文的 PDF，只嵌入用到的字（檔案小）', async () => {
    const body = contractBody({
      landlordName: '王大明', tenantNames: ['陳小華', '林美玲'], address: '台南市北區北成路73號', roomNo: '3A', isShop: false,
      start: '2026-01-01', end: '2026-12-31', rent: 8000, dueDay: 10, deposit: 16000, depositPaidBy: '2025-01-01',
      handover: ['冷氣遙控器', '衣櫥'], sentOn: '2025-12-01', reviewUntil: '2025-12-04',
    });
    const pdf = await buildRenewalPdf({
      renewalId: '3f2a9c1e-1111-2222-3333-444455556666', body, bodySha256: 'a'.repeat(64), generatedAt: '115/12/18 10:22:01',
      signers: [
        { role: '出租人（甲方）', name: '王大明', signedAt: '115/12/15 09:00:12', signature: PNG, evidence: ['後台簽署'] },
        { role: '承租人（乙方）', name: '陳小華', signedAt: '115/12/18 10:20:00', signature: PNG, evidence: ['IP 1.2.3.4'] },
      ],
    });
    expect(pdf.length).toBeLessThan(300_000);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(doc.getTitle()).toBe('房屋租賃契約書');
  }, 20_000);
});
