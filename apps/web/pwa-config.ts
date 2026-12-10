import type { VitePWAOptions } from 'vite-plugin-pwa';

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'prompt',
  injectRegister: false,
  manifest: {
    id: '/',
    name: 'Sổ Chi Tiêu',
    short_name: 'Sổ Chi Tiêu',
    description: 'Ghi chép thu chi và quản lý ví cá nhân.',
    lang: 'vi',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#faf9f6',
    theme_color: '#6951a3',
    categories: ['finance', 'productivity'],
    icons: [
      { src: '/pwa/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/pwa/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    globPatterns: [
      'index.html',
      'assets/**/*.{js,css,woff,woff2}',
      'pwa/icon*.{png,svg}',
      'pwa/maskable-*.png',
      'pwa/apple-touch-icon.png',
    ],
    cleanupOutdatedCaches: true,
    skipWaiting: false,
    clientsClaim: false,
    navigateFallback: '/index.html',
    navigateFallbackAllowlist: [/^\/(?:login|wallets|reports|settings|categories)?\/?(?:\?.*)?$/],
    navigateFallbackDenylist: [/^\/api(?:\/|$)/, /^\/auth(?:\/|$)/],
    runtimeCaching: [],
  },
  devOptions: { enabled: false },
};
