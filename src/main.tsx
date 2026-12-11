import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { isConfigured } from './firebaseConfig'

// Liegt beim Start eine neue Version bereit, sie gleich jetzt übernehmen (einmal kurz neu laden).
// Während die App läuft, wird dagegen nie neu geladen.
navigator.serviceWorker?.getRegistration().then((reg) => {
  if (!reg?.waiting || !navigator.serviceWorker.controller) return
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  reg.waiting.postMessage({ type: 'SKIP_WAITING' })
})

const root = createRoot(document.getElementById('root')!)

if (isConfigured) {
  // Firebase erst laden, wenn die Konfiguration eingetragen ist
  import('./App').then(({ default: App }) =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
} else {
  root.render(
    <main className="center">
      <h1>Maushaltsplaner</h1>
      <p className="muted">Firebase ist noch nicht eingerichtet (src/firebaseConfig.ts).</p>
    </main>,
  )
}
