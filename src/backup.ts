import { collection, doc, getDoc, getDocs, Timestamp } from 'firebase/firestore'
import { db } from './firebase'

// Alle Bereiche des Haushalts. Kommt ein neuer Bereich dazu, hier ergänzen,
// damit er in der Sicherung landet (Firestore kann Unterbereiche im Browser nicht auflisten).
const COLLECTIONS = [
  'shoppingItems',
  'itemHistory',
  'shops',
  'recipes',
  'mealPlan',
  'tasks',
  'taskLog',
  'expenses',
  'expenseGroups',
  'reminders',
  'timers',
  'notes',
  'infos',
] as const

// Zeitstempel als lesbares Datum speichern
function plain(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
  return value
}

/** Lädt alle Daten des Haushalts als JSON-Datei herunter (bzw. öffnet auf dem Handy „Teilen/Sichern“). */
export async function downloadBackup(hid: string): Promise<string> {
  const household = await getDoc(doc(db, 'households', hid))
  const data: Record<string, unknown> = {
    app: 'Maushaltsplaner',
    version: 1,
    exportedAt: new Date().toISOString(),
    household: { id: hid, ...(plain(household.data()) as object) },
  }
  let count = 0
  for (const name of COLLECTIONS) {
    const snap = await getDocs(collection(db, 'households', hid, name))
    data[name] = snap.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as object) }))
    count += snap.size
  }

  const date = new Date().toISOString().slice(0, 10)
  const file = new File([JSON.stringify(data, null, 2)], `maushaltsplaner-sicherung-${date}.json`, { type: 'application/json' })

  // Handy: Teilen-Menü (z. B. „In Dateien sichern“), sonst normaler Download
  const isMobile = /iphone|ipad|android/i.test(navigator.userAgent)
  if (isMobile && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Maushaltsplaner-Sicherung' })
      return `${count} Einträge gesichert.`
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'Abgebrochen.'
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return `${count} Einträge gesichert.`
}
