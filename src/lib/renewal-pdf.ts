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
  details?: string[];      // 立契約人資料：身分證號碼、電話、住址、緊急聯絡人
}

export interface RenewalPdfInput {
  renewalId: string;
  body: string;            // 續約書全文
  bodySha256: string;
  signers: PdfSigner[];
  generatedAt: string;
  signedDate?: string;     // 「中華民國115年12月18日」
}

const A4 = { w: 595.28, h: 841.89 };
const M = 56;
/** 版面上固定文字（子集化時一定要包含）。 */
const LABELS = '立契約人簽名：簽署時間電子紀錄文件編號續約書全文指紋說明雙方時系統均比對上列確認內容與本完全相同產生第頁、，。：（）／・';
const INK = rgb(0.1, 0.12, 0.2), NAVY = rgb(0.12, 0.2, 0.42), GREY = rgb(0.4, 0.42, 0.48);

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
    input.signers.map((s) => s.role + s.name + s.signedAt + s.evidence.join('') + (s.details ?? []).join('')).join('') + (input.signedDate ?? '')));
  for (let c = 0x20; c < 0x7f; c++) used.add(String.fromCharCode(c));
  const ttf = await subsetFont(await readFile(FONT_PATH), [...used].join(''), { targetFormat: 'truetype' });
  const font = await doc.embedFont(ttf, { subset: false, features: { locl: false, frac: false, numr: false, dnom: false } });
  doc.setTitle(input.body.split('\n')[0]!.replace(/^# /, ''));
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

  // 本文：# 標題（置中）、## 小標、條文與 ※＊ 開頭段落續行縮排（版面標記見 core/lease-template.ts）
  const lines = input.body.split('\n');
  lines.forEach((para, idx) => {
    if (para.startsWith('# ')) {
      const t = para.slice(2);
      if (idx > 0) newPage();
      const w = font.widthOfTextAtSize(t, 18);
      page.drawText(t, { x: (A4.w - w) / 2, y: y - 18, size: 18, font, color: INK });
      y -= 38;
      return;
    }
    if (para.startsWith('## ')) { y -= 6; ensure(40); text(para.slice(3), 13, NAVY, 0, 22); return; }
    const m = /^(第[一二三四五六七八九十百]+條：|[※＊])/.exec(para);
    const prefix = m?.[1] ?? '';
    const indent = prefix ? font.widthOfTextAtSize(prefix, 11) : 0;
    wrap(para.slice(prefix.length), font, 11, width - indent).forEach((l, i) => {
      ensure(18);
      if (i === 0 && prefix) page.drawText(prefix, { x: M, y: y - 11, size: 11, font, color: INK });
      page.drawText(l, { x: M + indent, y: y - 11, size: 11, font, color: INK });
      y -= 18;
    });
    y -= 3;
  });

  // 簽名欄（立契約人資料照紙本：身分證號碼、電話、住址、緊急聯絡人）
  y -= 16;
  ensure(30);
  page.drawText('立契約人', { x: M, y: y - 14, size: 14, font, color: INK });
  y -= 30;
  const images: PDFImage[] = [];
  for (const s of input.signers) images.push(await doc.embedPng(s.signature));
  input.signers.forEach((s, i) => {
    const img = images[i]!;
    const details = s.details ?? [];
    const textH = 18 + details.length * 15 + 16;
    const h = 60, w = Math.min(200, (img.width / img.height) * h);
    const blockH = Math.max(h + 8, textH);
    ensure(blockH + 16);
    let ty = y;
    page.drawText(`${s.role}：${s.name}`, { x: M, y: ty - 12, size: 12, font, color: INK }); ty -= 18;
    for (const d of details) { page.drawText(d, { x: M + 10, y: ty - 10, size: 10, font, color: INK }); ty -= 15; }
    page.drawText(`簽署時間：${s.signedAt}`, { x: M + 10, y: ty - 10, size: 9, font, color: GREY });
    page.drawText('簽名：', { x: M + 270, y: y - 24, size: 10, font, color: GREY });
    page.drawImage(img, { x: M + 300, y: y - h - 4, width: w, height: h });
    page.drawLine({ start: { x: M + 300, y: y - h - 6 }, end: { x: A4.w - M, y: y - h - 6 }, thickness: 0.5, color: GREY });
    y -= blockH + 16;
  });
  if (input.signedDate) { ensure(24); text(input.signedDate, 12, INK); }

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
