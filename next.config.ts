import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // exceljs 只在伺服器端使用；subset-font（HarfBuzz wasm）產生續約書 PDF 用
  serverExternalPackages: ['exceljs', 'subset-font', 'harfbuzzjs', 'fontverter', '@pdf-lib/fontkit'],
  // 續約書 PDF 用的中文字型要一起部署
  outputFileTracingIncludes: {
    '/api/liff/renew': ['./assets/fonts/**'],
    '/units/[id]': ['./assets/fonts/**'],
  },
  // LIFF Endpoint 若誤設為 /liff/meter，liff.line.me/{id}/payment 會被導到 /liff/meter/payment：轉回正確頁面
  async redirects() {
    return [{ source: '/liff/:base(meter|payment|repair|renew)/:sub(meter|payment|repair|renew)', destination: '/liff/:sub', permanent: false }];
  },
};

export default nextConfig;
