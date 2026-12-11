// Kosten-Änderungen sammeln und gebündelt an die andere Person melden (wie bei der Einkaufsliste).
import { onIdTokenChanged } from 'firebase/auth'
import { auth } from '../firebase'

export type CostEvent =
  | { type: 'added' | 'edited' | 'deleted'; title: string; amount: number; share: number; group: string }
  /** Ausgleich: fromSender = die meldende Person hat bezahlt, sonst hat die andere Person bezahlt */
  | { type: 'settled'; amount: number; fromSender: boolean; group: string }
  | { type: 'imported'; count: number; group: string }

let pending: { householdId: string; costs: CostEvent[] } | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const DELAY_MS = 30_000

let cachedIdToken = ''
onIdTokenChanged(auth, async (u) => {
  cachedIdToken = u ? await u.getIdToken() : ''
})

export function noteCost(householdId: string, event: CostEvent) {
  if (!pending || pending.householdId !== householdId) pending = { householdId, costs: [] }
  // Eine gerade erst eingetragene und wieder gelöschte Ausgabe muss niemand erfahren
  if (event.type === 'deleted') {
    const i = pending.costs.findIndex((e) => e.type === 'added' && e.title === event.title && e.amount === event.amount)
    if (i >= 0) {
      pending.costs.splice(i, 1)
      schedule()
      return
    }
  }
  pending.costs.push(event)
  schedule()
}

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(flush, DELAY_MS)
}

function flush() {
  clearTimeout(timer)
  const p = pending
  pending = null
  if (!p || p.costs.length === 0 || !cachedIdToken) return
  void fetch('/api/notify', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cachedIdToken}` },
    body: JSON.stringify(p),
  }).catch(() => {})
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush()
})
window.addEventListener('pagehide', flush)
