import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Zeitpunkt des Builds, wird im Haushalt-Tab als App-Version angezeigt
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: { maximumFileSizeToCacheInBytes: 3 * 1024 * 1024 },
      includeAssets: ['favicon.svg', 'apple-touch-icon-v3.png'],
      manifest: {
        name: 'Maushaltsplaner',
        short_name: 'Maushaltsplaner',
        description: 'Einkaufsliste, Rezepte, Aufgaben und Kosten für euren Haushalt',
        lang: 'de',
        theme_color: '#2f7d5b',
        background_color: '#f6f7f5',
        display: 'standalone',
        start_url: '/',
        // Android: Rezept-Links aus dem Browser direkt an die App teilen
        share_target: {
          action: '/',
          method: 'GET',
          params: { title: 'title', text: 'text', url: 'url' },
        },
        icons: [
          { src: 'icon-192-v3.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512-v3.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512-v3.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
