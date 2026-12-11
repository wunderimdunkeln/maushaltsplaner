import { arrayUnion, doc, setDoc } from 'firebase/firestore'
import { getMessaging, getToken, isSupported } from 'firebase/messaging'
import { app, auth, db } from './firebase'
import { vapidKey } from './firebaseConfig'

export type PushState = 'unsupported' | 'not-installed' | 'denied' | 'off' | 'on'

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
const isStandalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

export async function pushState(): Promise<PushState> {
  if (isIOS && !isStandalone) return 'not-installed'
  if (!('Notification' in window) || !(await isSupported())) return 'unsupported'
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
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration })
  if (token) await setDoc(doc(db, 'users', uid), { fcmTokens: arrayUnion(token) }, { merge: true })
}

// ---- Änderungen sammeln und gebündelt melden ----

type Pending = { householdId: string; added: string[]; checked: string[] }
let pending: Pending | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const DELAY_MS = 30_000 // 30 s nach der letzten Änderung wird gesendet

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(flush, DELAY_MS)
}

function buffer(householdId: string) {
  if (!pending || pending.householdId !== householdId) pending = { householdId, added: [], checked: [] }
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

export function noteRemoved(householdId: string, name: string) {
  if (!pending || pending.householdId !== householdId) return
  pending.added = pending.added.filter((n) => n !== name)
  schedule()
}

async function flush() {
  clearTimeout(timer)
  const p = pending
  pending = null
  if (!p || (p.added.length === 0 && p.checked.length === 0)) return
  const user = auth.currentUser
  if (!user) return
  const idToken = await user.getIdToken()
  await fetch('/api/notify', {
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
