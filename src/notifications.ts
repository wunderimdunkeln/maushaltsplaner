import { arrayUnion, doc, setDoc } from 'firebase/firestore'
import { onIdTokenChanged } from 'firebase/auth'
import { app, auth, db } from './firebase'
import { vapidKey } from './firebaseConfig'

export type PushState = 'unsupported' | 'not-installed' | 'denied' | 'off' | 'on'

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
const isStandalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

export async function pushState(): Promise<PushState> {
  if (isIOS && !isStandalone) return 'not-installed'
  if (!('Notification' in window)) return 'unsupported'
  const { isSupported } = await import('firebase/messaging')
  if (!(await isSupported())) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  return Notification.permission === 'granted' ? 'on' : 'off'
}

/** Erlaubnis holen und das Gerät für Push-Nachrichten registrieren. */
export async function enablePush(uid: string) {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return false
  await registerDevice(uid)
  return true
}

/** Token (erneut) speichern, z. B. bei jedem App-Start, falls Erlaubnis besteht. */
export async function registerDevice(uid: string) {
  if (vapidKey.startsWith('HIER')) return
  const registration = await navigator.serviceWorker.ready
  const { getMessaging, getToken } = await import('firebase/messaging')
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration })
  if (token) await setDoc(doc(db, 'users', uid), { fcmTokens: arrayUnion(token) }, { merge: true })
}

// ---- Änderungen sammeln und gebündelt melden ----

type Pending = { householdId: string; added: string[]; checked: string[]; recipes: string[]; tasks: string[]; notes: string[] }
let pending: Pending | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const DELAY_MS = 30_000 // 30 s nach der letzten Änderung wird gesendet

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(flush, DELAY_MS)
}

function buffer(householdId: string) {
  if (!pending || pending.householdId !== householdId) pending = { householdId, added: [], checked: [], recipes: [], tasks: [], notes: [] }
  return pending
}

export function noteAdded(householdId: string, name: string) {
  const p = buffer(householdId)
  if (!p.added.includes(name)) p.added.push(name)
  schedule()
}

export function noteChecked(householdId: string, name: string, checked: boolean) {
  const p = buffer(householdId)
  p.checked = p.checked.filter((n) => n !== name)
  if (checked) p.checked.push(name)
  schedule()
}

/** Neues Rezept angelegt (wird mit anderen Änderungen gebündelt gemeldet) */
export function noteRecipe(householdId: string, title: string) {
  const p = buffer(householdId)
  if (title && !p.recipes.includes(title)) p.recipes.push(title)
  schedule()
}

/** Neue Aufgabe angelegt */
export function noteTask(householdId: string, title: string) {
  const p = buffer(householdId)
  if (title && !p.tasks.includes(title)) p.tasks.push(title)
  schedule()
}

/** Neue Notiz auf der Pinnwand */
export function noteBoard(householdId: string, text: string) {
  const p = buffer(householdId)
  const t = text.trim().slice(0, 120)
  if (t && !p.notes.includes(t)) p.notes.push(t)
  schedule()
}

/** Meldet dem Server, dass eine neue App-Version bereitliegt. Er schickt dann einmalig eine
 *  Push-Nachricht mit den Neuerungen an die anderen Haushaltsmitglieder. */
export async function reportNewVersion() {
  try {
    await auth.authStateReady()
    const user = auth.currentUser
    if (!user) return
    await fetch('/api/notify-update', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
    })
  } catch {
    // offline o. ä.: das nächste Gerät meldet es
  }
}

export function noteRemoved(householdId: string, name: string) {
  if (!pending || pending.householdId !== householdId) return
  pending.added = pending.added.filter((n) => n !== name)
  schedule()
}

/** Sendet eine Test-Nachricht an die eigenen Geräte und liefert eine lesbare Diagnose. */
export async function sendTest(): Promise<string> {
  const user = auth.currentUser
  if (!user) return 'Nicht angemeldet.'
  try {
    const res = await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ test: true }),
    })
    const text = await res.text()
    if (!res.ok) return `Server-Fehler ${res.status}: ${text.slice(0, 300)}`
    const r = JSON.parse(text) as { tokens: number; sent: number; errors: string[] }
    return `Geräte: ${r.tokens}, gesendet: ${r.sent}${r.errors.length ? `, Fehler: ${r.errors.join(' | ')}` : ''}`
  } catch (e) {
    return `Fehler: ${e instanceof Error ? e.message : String(e)}`
  }
}

// Anmelde-Token vorhalten, damit beim Schließen der App sofort (ohne Warten) gesendet werden kann
let cachedIdToken = ''
onIdTokenChanged(auth, async (u) => {
  cachedIdToken = u ? await u.getIdToken() : ''
})

function flush() {
  clearTimeout(timer)
  const p = pending
  pending = null
  if (!p || (p.added.length + p.checked.length + p.recipes.length + p.tasks.length + p.notes.length === 0)) return
  const idToken = cachedIdToken
  if (!idToken) return
  void fetch('/api/notify', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify(p),
  }).catch(() => {})
}

// Beim Verlassen der App sofort senden, damit nichts verloren geht
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush()
})
window.addEventListener('pagehide', flush)
