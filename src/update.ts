import { useSyncExternalStore } from 'react'

// App-Updates: Neue Versionen werden nie mitten in der Nutzung eingespielt, sondern
// - automatisch beim Start (auch wenn das Update erst in den ersten Sekunden fertig lädt),
// - automatisch, wenn die App nach längerer Pause wieder geöffnet wird
//   (iPhone/Android schließen eine installierte App oft nicht, sie wird nur pausiert),
// - oder per Knopf im Haushalt-Tab, sobald eines bereitliegt.

const START_WINDOW_MS = 15_000
const RESUME_AFTER_MS = 5 * 60_000
const CHECK_EVERY_MS = 30 * 60_000

export type UpdateState = 'idle' | 'checking' | 'available' | 'current' | 'applying'

let state: UpdateState = 'idle'
let registration: ServiceWorkerRegistration | null = null
const listeners = new Set<() => void>()

function set(s: UpdateState) {
  state = s
  listeners.forEach((l) => l())
}

/** Neue Version übernehmen und die App einmal neu laden */
export function applyUpdate() {
  const reg = registration
  if (state === 'applying' || !reg?.waiting || !navigator.serviceWorker.controller) return
  set('applying')
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  reg.waiting.postMessage({ type: 'SKIP_WAITING' })
}

/** Auf ein gerade ladendes Update achten; bis `autoUntil` wird es sofort übernommen */
function watchInstalling(reg: ServiceWorkerRegistration, autoUntil = 0) {
  const sw = reg.installing
  const done = () => {
    if (!reg.waiting) return
    if (Date.now() < autoUntil) applyUpdate()
    else if (state !== 'applying') set('available')
  }
  if (!sw) return done()
  sw.addEventListener('statechange', () => {
    if (sw.state === 'installed') done()
  })
}

/** Beim Server nachsehen, ob es eine neue Version gibt */
export async function checkForUpdate(autoUntil = 0) {
  const reg = registration
  if (!reg) return
  if (reg.waiting) return watchInstalling(reg, autoUntil)
  const manual = autoUntil === 0 && state !== 'available'
  if (manual) set('checking')
  try {
    await reg.update()
  } catch {
    // offline o. ä.
  }
  if (reg.installing || reg.waiting) watchInstalling(reg, autoUntil)
  else if (manual) set('current')
}

export function initUpdates() {
  if (!('serviceWorker' in navigator)) return
  const startedAt = Date.now()
  let hiddenAt = 0
  navigator.serviceWorker.getRegistration().then((reg) => {
    if (!reg) return
    registration = reg
    watchInstalling(reg, startedAt + START_WINDOW_MS)
    reg.addEventListener('updatefound', () => watchInstalling(reg, startedAt + START_WINDOW_MS))
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      // Nach längerer Pause wie ein Neustart behandeln
      if (hiddenAt && Date.now() - hiddenAt >= RESUME_AFTER_MS) void checkForUpdate(Date.now() + START_WINDOW_MS)
    })
    // Während die App offen ist, regelmäßig nachsehen (dann nur Hinweis, kein Neuladen)
    setInterval(() => {
      if (document.visibilityState === 'visible') void checkForUpdate()
    }, CHECK_EVERY_MS)
  })
}

export function useUpdateState() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}
