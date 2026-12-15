import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import subsetFont from 'subset-font';
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';

/** 思源黑體（Noto Sans TC，SIL OFL）。只嵌入用到的字，PDF 通常 100KB 以內。 */
const FONT_PATH = path.join(process.cwd(), 'assets/fonts/NotoSansTC-Regular.ttf');

export interface PdfSigner {
  role: string;            // 「出租人（甲方）」「承租人（乙方）」
  name: string;
  signedAt: string;        // 台北時間文字
  signature: Uint8Array;   // PNG
  evidence: string[];      // 簽署紀錄（身分驗證方式、IP、裝置…）
}

export interface RenewalPdfInput {
  renewalId: string;
  body: string;            // 續約書全文
  bodySha256: string;
  signers: PdfSigner[];
  generatedAt: string;
}

const A4 = { w: 595.28, h: 841.89 };
const M = 56;
/** 版面上固定文字（子集化時一定要包含）。 */
const LABELS = '立約人簽署時間電子紀錄文件編號續約書全文指紋說明雙方時系統均比對上列確認內容與本完全相同產生第頁、，。：（）／・';
const INK = rgb(0.1, 0.12, 0.2), GREY = rgb(0.4, 0.42, 0.48);

/** 依實際字寬斷行（中文可在任意字之間斷行）。 */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of Array.from(para)) {
      if (font.widthOfTextAtSize(line + ch, size) > width && line) { out.push(line); line = ch; }
      else line += ch;
    }
    out.push(line);
  }
  return out;
}

/** 產生已簽署的續約書 PDF：本文、雙方簽名、簽署紀錄（含全文指紋）。 */
export async function buildRenewalPdf(input: RenewalPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // pdf-lib 內建的子集化會讓中文字消失，改用 HarfBuzz 先裁出用到的字再完整嵌入
  const used = new Set(Array.from(LABELS + input.body + input.renewalId + input.bodySha256 + input.generatedAt +
    input.signers.map((s) => s.role + s.name + s.signedAt + s.evidence.join('')).join('')));
  for (let c = 0x20; c < 0x7f; c++) used.add(String.fromCharCode(c));
  const ttf = await subsetFont(await readFile(FONT_PATH), [...used].join(''), { targetFormat: 'truetype' });
  const font = await doc.embedFont(ttf, { subset: false, features: { locl: false, frac: false, numr: false, dnom: false } });
  doc.setTitle('房屋租賃續約書');
  doc.setCreator('租務管理系統');
  doc.setCreationDate(new Date());

  let page: PDFPage = doc.addPage([A4.w, A4.h]);
  let y = A4.h - M;
  const width = A4.w - M * 2;
  const pages: PDFPage[] = [page];
  const newPage = () => { page = doc.addPage([A4.w, A4.h]); pages.push(page); y = A4.h - M; };
  const ensure = (h: number) => { if (y - h < M + 20) newPage(); };
  const text = (s: string, size = 12, color = INK, indent = 0, lh = size * 1.7) => {
    for (const line of wrap(s, font, size, width - indent)) {
      ensure(lh);
      page.drawText(line, { x: M + indent, y: y - size, size, font, color });
      y -= lh;
    }
  };

  // 本文：第一行為標題（置中、大字）
  const [title, ...rest] = input.body.split('\n');
  const tw = font.widthOfTextAtSize(title!, 20);
  page.drawText(title!, { x: (A4.w - tw) / 2, y: y - 20, size: 20, font, color: INK });
  y -= 44;
  for (const para of rest) {
    if (!para) { y -= 8; continue; }
    // 條款「一、」之後的續行縮排對齊
    const m = /^([一二三四五六七八九十]+、)/.exec(para);
    if (m) {
      const indent = font.widthOfTextAtSize(m[1]!, 12);
      const lines = wrap(para.slice(m[1]!.length), font, 12, width - indent);
      lines.forEach((l, i) => {
        ensure(20);
        if (i === 0) page.drawText(m[1]!, { x: M, y: y - 12, size: 12, font, color: INK });
        page.drawText(l, { x: M + indent, y: y - 12, size: 12, font, color: INK });
        y -= 20;
      });
      y -= 4;
    } else text(para);
  }

  // 簽名欄
  y -= 16;
  ensure(30);
  page.drawText('立約人', { x: M, y: y - 14, size: 14, font, color: INK });
  y -= 30;
  const images: PDFImage[] = [];
  for (const s of input.signers) images.push(await doc.embedPng(s.signature));
  input.signers.forEach((s, i) => {
    const img = images[i]!;
    const h = 60, w = Math.min(200, (img.width / img.height) * h);
    ensure(h + 30);
    page.drawText(`${s.role}：${s.name}`, { x: M, y: y - 12, size: 12, font, color: INK });
    page.drawText(`簽署時間：${s.signedAt}`, { x: M, y: y - 30, size: 10, font, color: GREY });
    page.drawImage(img, { x: M + 260, y: y - h + 6, width: w, height: h });
    page.drawLine({ start: { x: M + 250, y: y - h + 4 }, end: { x: A4.w - M, y: y - h + 4 }, thickness: 0.5, color: GREY });
    y -= h + 22;
  });

  // 簽署紀錄（稽核軌跡）
  y -= 10;
  ensure(60);
  page.drawLine({ start: { x: M, y }, end: { x: A4.w - M, y }, thickness: 0.5, color: GREY });
  y -= 8;
  text('電子簽署紀錄', 13, INK);
  text(`文件編號：${input.renewalId}`, 9, GREY);
  text(`續約書全文指紋（SHA-256）：${input.bodySha256}`, 9, GREY);
  text('說明：雙方簽署時，系統均比對上列指紋，確認簽署內容與本文件完全相同。', 9, GREY);
  for (const s of input.signers) {
    y -= 4;
    text(`${s.role} ${s.name}　${s.signedAt}`, 9, INK);
    for (const e of s.evidence) text(`・${e}`, 9, GREY, 10);
  }
  text(`PDF 產生時間：${input.generatedAt}`, 9, GREY);

  // 頁碼
  pages.forEach((p, i) => {
    const s = `第 ${i + 1} / ${pages.length} 頁　文件編號 ${input.renewalId.slice(0, 8)}`;
    p.drawText(s, { x: A4.w - M - font.widthOfTextAtSize(s, 8), y: M / 2, size: 8, font, color: GREY });
  });
  return doc.save();
}
