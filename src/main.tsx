import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { isConfigured } from './firebaseConfig'
import { initUpdates } from './update'
import { applyTheme } from './theme'

applyTheme()
initUpdates()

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
