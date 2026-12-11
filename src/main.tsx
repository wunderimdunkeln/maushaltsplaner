import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { isConfigured } from './firebaseConfig'

// Neue Versionen nur in ruhigen Momenten übernehmen, nie mitten in der Nutzung:
// - beim Start (auch wenn das Update erst in den ersten Sekunden fertig geladen wird)
// - wenn die App nach längerer Pause wieder in den Vordergrund kommt (iPhone/Android
//   schließen eine installierte App oft nicht wirklich, sie wird nur pausiert)
const START_WINDOW_MS = 15_000
const RESUME_AFTER_MS = 5 * 60_000
const startedAt = Date.now()
let hiddenAt = 0
let applying = false

function applyUpdate(reg: ServiceWorkerRegistration) {
  if (applying || !reg.waiting || !navigator.serviceWorker.controller) return
  applying = true
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  reg.waiting.postMessage({ type: 'SKIP_WAITING' })
}

function applyWhenInstalled(reg: ServiceWorkerRegistration, deadline: number) {
  const sw = reg.installing
  if (!sw) return applyUpdate(reg)
  sw.addEventListener('statechange', () => {
    if (sw.state === 'installed' && Date.now() < deadline) applyUpdate(reg)
  })
}

navigator.serviceWorker?.getRegistration().then((reg) => {
  if (!reg) return
  applyWhenInstalled(reg, startedAt + START_WINDOW_MS)
  reg.addEventListener('updatefound', () => {
    if (Date.now() < startedAt + START_WINDOW_MS) applyWhenInstalled(reg, startedAt + START_WINDOW_MS)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    if (!hiddenAt || Date.now() - hiddenAt < RESUME_AFTER_MS) return
    // Nach längerer Pause wie ein Neustart behandeln: wartendes Update übernehmen oder nachsehen
    const resumedAt = Date.now()
    if (reg.waiting) return applyUpdate(reg)
    reg.update().then(() => applyWhenInstalled(reg, resumedAt + START_WINDOW_MS)).catch(() => {})
  })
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
