import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { pwaOptions } from './pwa-config';
import { readWebEnv } from './src/lib/env';

export default defineConfig(({ command, mode }) => {
  if (command === 'build')
    readWebEnv(loadEnv(mode, fileURLToPath(new URL('../..', import.meta.url)), 'VITE_'), true);
  return {
    plugins: [react(), tailwindcss(), VitePWA(pwaOptions)],
    envDir: '../..',
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
    preview: { host: '127.0.0.1', port: 5173, strictPort: true },
  };
});
