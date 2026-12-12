// Laufweg-Sortierung: Die App merkt sich pro Supermarkt, in welcher Reihenfolge
// Artikel abgehakt werden, und sortiert die Liste beim nächsten Einkauf danach.
//
// Jeder Laden ist ein Dokument households/{hid}/shops/{shopId} mit
//   name:   Anzeigename
//   pos:    { [artikelKey]: Zahl 0..1 }  gelernte Position (0 = am Eingang, 1 = an der Kasse)
//   catPos: { [kategorie]: Zahl 0..1 }   gelernte Position der Kategorie (für neue Artikel)
//   count:  { [artikelKey]: Anzahl }     wie oft der Artikel dort gekauft wurde
//   order:  Stelle in der Einkaufstour (kleiner = früher)
import { CATEGORIES } from './categories'

export type Shop = {
  id: string
  name: string
  pos?: Record<string, number>
  catPos?: Record<string, number>
  count?: Record<string, number>
  order?: number
}

/** Läden in Tour-Reihenfolge (ohne festgelegte Stelle: hinten, nach Name). */
export function sortShops(shops: Shop[]) {
  return [...shops].sort(
    (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.name.localeCompare(b.name, 'de'),
  )
}

/** Laden, in dem ein Artikel am häufigsten gekauft wird (bei Gleichstand der frühere in der Tour). */
export function homeShop(sortedShops: Shop[], key: string): Shop | undefined {
  let best: Shop | undefined
  let bestCount = 0
  for (const s of sortedShops) {
    const n = s.count?.[key] ?? 0
    if (n > bestCount) {
      best = s
      bestCount = n
    }
  }
  return best
}

/** Standard-Laden, solange noch keiner angelegt wurde. */
export const DEFAULT_SHOP: Shop = { id: 'standard', name: 'Supermarkt' }

/** Wie stark ein neuer Einkauf die bisher gelernte Position verschiebt (0..1). */
const LEARN_RATE = 0.4
/** Nach so langer Pause zählt das nächste Abhaken als neuer Einkauf. */
const TRIP_GAP_MS = 90 * 60 * 1000
/** Unter so vielen Artikeln lässt sich keine sinnvolle Reihenfolge lernen. */
const MIN_TRIP_ITEMS = 3

export const itemKey = (normalizedName: string) => normalizedName.replaceAll('/', '∕')

/** Standardposition einer Kategorie: ihre Stelle in der festen Kategorie-Reihenfolge. */
function defaultCatPos(cat: string) {
  const i = CATEGORIES.findIndex((c) => c.id === cat)
  return (i < 0 ? CATEGORIES.length - 1 : i) / (CATEGORIES.length - 1)
}

/** Sortierwert eines Artikels im Laden: gelernt, sonst über die Kategorie geschätzt. */
export function routeValue(shop: Shop, key: string, category: string) {
  const own = shop.pos?.[key]
  if (typeof own === 'number') return own
  const cat = shop.catPos?.[category]
  // Kleiner Aufschlag, damit unbekannte Artikel hinter bekannte derselben Stelle rutschen
  return (typeof cat === 'number' ? cat : defaultCatPos(category)) + 0.001
}

type Trip = { shop: string; total: number; count: number; lastAt: number }

const tripKey = (hid: string) => `mhp-trip-${hid}`

/**
 * Ein Artikel wurde abgehakt. Gibt die Änderungen für das Laden-Dokument zurück
 * (zum Speichern mit setDoc(..., { merge: true })) oder null, wenn nichts zu lernen ist.
 * openCount = Zahl der offenen Artikel direkt vor diesem Abhaken.
 */
export function learnCheck(
  hid: string,
  shop: Shop,
  key: string,
  category: string,
  openCount: number,
): { pos: Record<string, number>; catPos: Record<string, number> } | null {
  const now = Date.now()
  let trip: Trip | null = null
  try {
    trip = JSON.parse(localStorage.getItem(tripKey(hid)) ?? 'null')
  } catch {
    trip = null
  }
  if (!trip || trip.shop !== shop.id || now - trip.lastAt > TRIP_GAP_MS) {
    trip = { shop: shop.id, total: openCount, count: 0, lastAt: now }
  }
  // Während des Einkaufs neu hinzugekommene Artikel vergrößern die Strecke
  trip.total = Math.max(trip.total, trip.count + openCount)
  const index = trip.count
  trip.count++
  trip.lastAt = now
  localStorage.setItem(tripKey(hid), JSON.stringify(trip))

  if (trip.total < MIN_TRIP_ITEMS) return null
  const p = Math.min(1, index / (trip.total - 1))
  const blend = (old: number | undefined) => (typeof old === 'number' ? old + (p - old) * LEARN_RATE : p)
  return {
    pos: { [key]: round(blend(shop.pos?.[key])) },
    catPos: { [category]: round(blend(shop.catPos?.[category])) },
  }
}

/** Ein versehentliches Abhaken wurde rückgängig gemacht: nicht als Schritt im Einkauf zählen. */
export function forgetCheck(hid: string) {
  try {
    const trip: Trip | null = JSON.parse(localStorage.getItem(tripKey(hid)) ?? 'null')
    if (trip && trip.count > 0) {
      trip.count--
      localStorage.setItem(tripKey(hid), JSON.stringify(trip))
    }
  } catch {
    // egal
  }
}

/**
 * Artikel von Hand eine Stelle nach oben (-1) oder unten (+1) schieben.
 * values = Sortierwerte der offenen Artikel in Anzeige-Reihenfolge, index = Stelle des Artikels.
 */
export function movedValue(values: number[], index: number, dir: -1 | 1): number | null {
  const target = index + dir
  if (target < 0 || target >= values.length) return null
  const beyond = target + dir
  const edge = values[target] + dir * 0.02
  let next = beyond < 0 || beyond >= values.length ? edge : (values[target] + values[beyond]) / 2
  // Bei gleichen Werten trotzdem an dem Nachbarn vorbeiziehen
  if (dir * (next - values[target]) <= 0) next = values[target] + dir * 0.001
  return round(next)
}

const round = (n: number) => Math.round(n * 10000) / 10000
