import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    vue(),

    VitePWA({
      registerType: 'autoUpdate',

      manifest: {
        name: 'TaskFlow',
        short_name: 'TaskFlow',
        description: 'PWA-менеджер завдань',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f5f7fb',
        theme_color: '#2563eb',
        lang: 'uk',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },

      workbox: {
        navigateFallback: '/index.html',
        // Робота 2.14: Service Worker не обробляє /api/* (приватні відповіді не кешуються)
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: [
          '**/*.{html,js,css,png,svg,ico,woff2}',
        ],
        cleanupOutdatedCaches: true,
      },
    }),
  ],

  server: {
    host: '0.0.0.0',
    port: 5173,
    // Робота 2.14: локальний proxy — UI та /api на одному origin (без CORS).
    // Робота 2.15: у production той самий origin дає один Worker (dist + /api).
    proxy: { '/api': 'http://localhost:8787' },
  },
});
