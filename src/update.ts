import { useSyncExternalStore } from 'react'

// App-Updates: Die App sucht selbst nach neuen Versionen (beim Start, beim Zurückkehren
// in den Vordergrund und regelmäßig), spielt sie aber nur über den Knopf im Haushalt-Tab ein.

const RESUME_AFTER_MS = 60_000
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

/** Auf ein gerade ladendes Update achten und Bescheid geben, sobald es bereitliegt */
function watchInstalling(reg: ServiceWorkerRegistration) {
  const sw = reg.installing
  const done = () => {
    if (reg.waiting && navigator.serviceWorker.controller && state !== 'applying') {
      set('available')
      // Den Server die anderen per Push informieren lassen (er sendet pro Version nur einmal)
      import('./notifications').then((m) => m.reportNewVersion()).catch(() => {})
    }
  }
  if (!sw) return done()
  sw.addEventListener('statechange', () => {
    if (sw.state === 'installed') done()
  })
}

/** Beim Server nachsehen, ob es eine neue Version gibt */
export async function checkForUpdate(manual = false) {
  const reg = registration
  if (!reg) return
  if (reg.waiting) return watchInstalling(reg)
  manual = manual && state !== 'available'
  if (manual) set('checking')
  try {
    await reg.update()
  } catch {
    // offline o. ä.
  }
  if (reg.installing || reg.waiting) watchInstalling(reg)
  else if (manual) set('current')
}

export function initUpdates() {
  if (!('serviceWorker' in navigator)) return
  let hiddenAt = 0
  navigator.serviceWorker.getRegistration().then((reg) => {
    if (!reg) return
    registration = reg
    watchInstalling(reg)
    reg.addEventListener('updatefound', () => watchInstalling(reg))
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      // Nach einer Pause nachsehen, ob es inzwischen etwas Neues gibt
      if (hiddenAt && Date.now() - hiddenAt >= RESUME_AFTER_MS) void checkForUpdate()
    })
    // Während die App offen ist, regelmäßig nachsehen
    setInterval(() => {
      if (document.visibilityState === 'visible') void checkForUpdate()
    }, CHECK_EVERY_MS)
  })
}

export type ChangelogEntry = { id: string; date: string; items: string[] }

/** Änderungen der neuen Version, die die laufende Version noch nicht enthält */
export async function fetchNewChanges(): Promise<ChangelogEntry[]> {
  const res = await fetch('/changelog.json', { cache: 'no-store' })
  if (!res.ok) return []
  const all = (await res.json()) as ChangelogEntry[]
  const known = new Set(__CHANGELOG_IDS__)
  return all.filter((e) => !known.has(e.id))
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
