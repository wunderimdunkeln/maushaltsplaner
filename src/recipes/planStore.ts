import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase'

// Wochen-Essensplan: households/{id}/mealPlan, ein Eintrag pro Rezept und Tag
export type PlanEntry = {
  id: string
  /** Tag im Format JJJJ-MM-TT */
  date: string
  recipeId: string
  /** Titel zum Zeitpunkt des Einplanens (falls das Rezept später gelöscht wird) */
  title: string
  /** Faktor für die Zutatenmengen (1 = wie im Rezept) */
  factor: number
  /** Gewählte Portionen, falls das Rezept eine Portionenzahl hat */
  portions: number | null
}

export const planCol = (hid: string) => collection(db, 'households', hid, 'mealPlan')

export const addToPlan = (hid: string, entry: Omit<PlanEntry, 'id'>, createdBy: string) =>
  addDoc(planCol(hid), { ...entry, createdBy, createdAt: serverTimestamp() })

export const removeFromPlan = (hid: string, id: string) => deleteDoc(doc(planCol(hid), id))

const pad = (n: number) => String(n).padStart(2, '0')
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const fromISO = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}
export const todayISO = () => toISO(new Date())
export function addDays(iso: string, days: number) {
  const d = fromISO(iso)
  d.setDate(d.getDate() + days)
  return toISO(d)
}
/** Montag der Woche, in der der Tag liegt */
export function weekStart(iso: string) {
  const d = fromISO(iso)
  return addDays(iso, -((d.getDay() + 6) % 7))
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export function dayLabel(iso: string, long = false) {
  const today = todayISO()
  if (iso === today) return 'Heute'
  if (iso === addDays(today, 1)) return 'Morgen'
  const d = fromISO(iso)
  const wd = long ? d.toLocaleDateString('de-DE', { weekday: 'long' }) : WEEKDAYS[d.getDay()]
  return `${wd} ${d.getDate()}.${d.getMonth() + 1}.`
}
