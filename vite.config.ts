import react from '@vitejs/plugin-react'
import { readdirSync, readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Änderungen für den Update-Hinweis: je Datei in changelog/ ein Eintrag (siehe changelog/README.md)
type ChangelogEntry = { id: string; date: string; items: string[] }
function readChangelog(): ChangelogEntry[] {
  return readdirSync('changelog')
    .filter((f) => f.endsWith('.txt'))
    .sort()
    .reverse()
    .map((f) => ({
      id: f.replace(/\.txt$/, ''),
      date: f.slice(0, 10),
      items: readFileSync(`changelog/${f}`, 'utf8')
        .split('\n')
        .map((l) => l.replace(/^[-*•]\s*/, '').trim())
        .filter(Boolean),
    }))
}
const changelog = readChangelog()
function changelogPlugin(): Plugin {
  return {
    name: 'changelog',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'changelog.json', source: JSON.stringify(changelog) })
    },
  }
}

export default defineConfig({
  // Zeitpunkt des Builds, wird im Haushalt-Tab als App-Version angezeigt
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    // Welche Änderungen diese Version schon enthält
    __CHANGELOG_IDS__: JSON.stringify(changelog.map((e) => e.id)),
  },
  plugins: [
    react(),
    changelogPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: { maximumFileSizeToCacheInBytes: 3 * 1024 * 1024 },
      includeAssets: ['favicon.svg', 'apple-touch-icon-v3.png'],
      manifest: {
        name: 'Maushalt',
        short_name: 'Maushalt',
        description: 'Einkaufsliste, Rezepte, Aufgaben und Kosten für euren Haushalt',
        lang: 'de',
        // Android nimmt die Farbe der unteren Systemleiste fest aus dieser Angabe (nicht änderbar zur Laufzeit).
        // Neutral dunkel = passt zur Tab-Leiste im dunklen Design, egal welche Akzentfarbe gewählt ist.
        // Die obere Statusleiste folgt der gewählten Farbe über <meta name="theme-color"> (src/theme.ts).
        theme_color: '#1c221f',
        // Hintergrund des Android-Startbildschirms (fest, nicht zur Laufzeit änderbar): dunkel wie --bg im dunklen Design
        background_color: '#121614',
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
