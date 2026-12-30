import { defineConfig } from 'vite'; import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
  base: './', worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
  plugins: [VitePWA({ registerType: 'autoUpdate', includeAssets: ['icon.svg', 'icon-192.png'],
    manifest: { name: 'Dolakha Drive', short_name: 'Dolakha', description: 'Drive the real roads of Dolakha, Nepal', theme_color: '#10231f', background_color: '#10231f', display: 'fullscreen', orientation: 'landscape', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] },
    workbox: { globPatterns: ['**/*.{js,css,html,svg,png,webp,jpg,bin,json,woff2}'], maximumFileSizeToCacheInBytes: 9e6 } })],
});
