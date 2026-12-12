// Eieruhr: gespeicherte Timer (für den ganzen Haushalt, Firestore) und laufende Timer (nur auf
// diesem Gerät, localStorage). Laufende Timer merken sich ihre Endzeit, damit sie auch nach dem
// Neuladen oder Tab-Wechsel richtig weiterlaufen.

import { collection, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { db } from '../firebase'

export type TimerPreset = { id: string; name: string; seconds: number; order: number }

export type RunningTimer = {
  id: string
  name: string
  /** Gesamtdauer in Sekunden (für den Fortschrittsbalken) */
  total: number
  /** Endzeitpunkt in ms, solange der Timer läuft */
  endsAt: number | null
  /** Restzeit in ms, solange er pausiert ist */
  pausedLeft: number | null
  /** Ist abgelaufen und klingelt */
  ringing: boolean
}

export const DEFAULT_PRESETS: TimerPreset[] = [
  { id: 'default-eier-weich', name: 'Eier weich', seconds: 6 * 60, order: 1 },
  { id: 'default-eier-wachsweich', name: 'Eier wachsweich', seconds: 8 * 60, order: 2 },
  { id: 'default-eier-hart', name: 'Eier hart', seconds: 10 * 60, order: 3 },
  { id: 'default-nudeln', name: 'Nudeln', seconds: 10 * 60, order: 4 },
  { id: 'default-reis', name: 'Reis', seconds: 18 * 60, order: 5 },
]

const col = (hid: string) => collection(db, 'households', hid, 'timers')

/** Gespeicherte Timer des Haushalts; beim allerersten Mal werden Vorschläge angelegt. */
export function usePresets(hid: string | undefined) {
  const [presets, setPresets] = useState<TimerPreset[] | null>(null)
  useEffect(() => {
    if (!hid) return
    const seededKey = `eieruhr-vorschlaege-${hid}`
    return onSnapshot(col(hid), (snap) => {
      // Vorschläge nur einmal pro Gerät anlegen, damit gelöschte Timer nicht wiederkommen
      if (snap.empty && !snap.metadata.fromCache && !localStorage.getItem(seededKey)) {
        localStorage.setItem(seededKey, '1')
        // Feste IDs: legen beide Partner gleichzeitig an, entstehen keine Doppelten
        DEFAULT_PRESETS.forEach((p) => setDoc(doc(col(hid), p.id), { name: p.name, seconds: p.seconds, order: p.order }))
        return
      }
      setPresets(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<TimerPreset, 'id'>) }))
          .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
      )
    }, () => setPresets([]))
  }, [hid])
  return presets
}

export async function savePreset(hid: string, preset: Omit<TimerPreset, 'id'>, id?: string) {
  const ref = id ? doc(col(hid), id) : doc(col(hid))
  await setDoc(ref, preset)
}

export const deletePreset = (hid: string, id: string) => deleteDoc(doc(col(hid), id))

// ---------- laufende Timer (pro Gerät) ----------

const KEY = 'eieruhr-laufend'
let running: RunningTimer[] = load()
const listeners = new Set<() => void>()

function load(): RunningTimer[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as RunningTimer[]
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function commit(next: RunningTimer[]) {
  running = next
  localStorage.setItem(KEY, JSON.stringify(next))
  listeners.forEach((l) => l())
}

export function useRunningTimers() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => running,
  )
}

export function startTimer(name: string, seconds: number) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  commit([...running, { id, name, total: seconds, endsAt: Date.now() + seconds * 1000, pausedLeft: null, ringing: false }])
}

export function remainingMs(t: RunningTimer, now = Date.now()) {
  if (t.ringing) return 0
  if (t.pausedLeft != null) return t.pausedLeft
  return Math.max(0, (t.endsAt ?? now) - now)
}

const update = (id: string, fn: (t: RunningTimer) => RunningTimer) => commit(running.map((t) => (t.id === id ? fn(t) : t)))

export const pauseTimer = (id: string) => update(id, (t) => ({ ...t, pausedLeft: remainingMs(t), endsAt: null }))
export const resumeTimer = (id: string) =>
  update(id, (t) => ({ ...t, endsAt: Date.now() + (t.pausedLeft ?? 0), pausedLeft: null }))
export const addMinute = (id: string) =>
  update(id, (t) =>
    t.ringing
      ? { ...t, ringing: false, endsAt: Date.now() + 60_000, pausedLeft: null, total: 60 }
      : t.pausedLeft != null
        ? { ...t, pausedLeft: t.pausedLeft + 60_000, total: t.total + 60 }
        : { ...t, endsAt: (t.endsAt ?? Date.now()) + 60_000, total: t.total + 60 },
  )
export const stopTimer = (id: string) => commit(running.filter((t) => t.id !== id))

/** Prüft, welche Timer abgelaufen sind; gibt true zurück, wenn gerade einer neu klingelt. */
export function checkExpired(now = Date.now()) {
  const due = running.filter((t) => !t.ringing && t.endsAt != null && t.endsAt <= now)
  if (!due.length) return false
  commit(running.map((t) => (due.includes(t) ? { ...t, ringing: true, endsAt: null } : t)))
  return true
}

export function formatTime(ms: number) {
  const s = Math.ceil(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}

export function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  if (!m) return `${s} Sek.`
  return s ? `${m} Min. ${s} Sek.` : `${m} Min.`
}
