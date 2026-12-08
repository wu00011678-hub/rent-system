import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // exceljs 只在伺服器端使用
  serverExternalPackages: ['exceljs'],
  // LIFF Endpoint 若誤設為 /liff/meter，liff.line.me/{id}/payment 會被導到 /liff/meter/payment：轉回正確頁面
  async redirects() {
    return [{ source: '/liff/:base(meter|payment|repair)/:sub(meter|payment|repair)', destination: '/liff/:sub', permanent: false }];
  },
};

export default nextConfig;
