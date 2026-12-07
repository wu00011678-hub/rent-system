import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // exceljs 只在伺服器端使用
  serverExternalPackages: ['exceljs'],
};

export default nextConfig;
