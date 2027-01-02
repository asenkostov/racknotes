import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';

import { NETWORK_ONLY_PAGES } from './pwa-routes.ts';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    svelte(),
    VitePWA({
      // The public demo (GitHub Pages) is a plain page: nothing to install, no cached copy left behind.
      disable: process.env.VITE_DEMO === '1',
      // The app asks before switching to a new version (src/web/lib/pwa.svelte.ts),
      // so an update never reloads a half-filled form.
      registerType: 'prompt',
      injectRegister: false,
      // Cloudflare Access sits in front of everything: without the session cookie the
      // manifest request is redirected to the login page and Chrome refuses to install.
      useCredentials: true,
      includeAssets: ['icon.svg'],
      manifest: {
        id: '/',
        name: 'RackNotes · Теренен опис',
        short_name: 'RackNotes',
        lang: 'bg',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#F2F4F3',
        theme_color: '#13232B',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: NETWORK_ONLY_PAGES,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // pdf.js is only needed to import a floor drawing; fetched on first use instead of at install.
        globIgnores: ['**/pdf*.js', '**/pdf*.mjs'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/assets/pdf'),
            handler: 'CacheFirst',
            options: { cacheName: 'pdfjs', expiration: { maxEntries: 10 } }
          },
          {
            // Elevation images from the device type library, kept for offline use.
            urlPattern: ({ url }) => url.origin === 'https://raw.githubusercontent.com' && url.pathname.startsWith('/netbox-community/devicetype-library/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'dtl-images',
              expiration: { maxEntries: 3000, maxAgeSeconds: 365 * 24 * 3600 },
              cacheableResponse: { statuses: [0, 200] }
            }
          }
        ]
      }
    })
  ],
  build: { outDir: 'dist', sourcemap: true }
});
