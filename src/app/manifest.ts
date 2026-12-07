import type { MetadataRoute } from 'next';

/** 管理後台 PWA：可加到手機主畫面 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '租務管理後台', short_name: '租務後台', start_url: '/', display: 'standalone',
    background_color: '#eef2f9', theme_color: '#112243', lang: 'zh-Hant-TW',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
