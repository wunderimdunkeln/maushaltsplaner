import type { Firestore } from 'firebase-admin/firestore'

// Zeitstempel als lesbares Datum speichern
function plain(value: unknown): unknown {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString()
  }
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
  return value
}

/** Alle Daten eines Haushalts als JSON (gleiches Format wie die Sicherung in der App). */
export async function buildBackup(db: Firestore, hid: string) {
  const ref = db.doc(`households/${hid}`)
  const household = await ref.get()
  const data: Record<string, unknown> = {
    app: 'Maushaltsplaner',
    version: 1,
    exportedAt: new Date().toISOString(),
    household: { id: hid, ...(plain(household.data()) as object) },
  }
  let count = 0
  // Der Server kann alle Bereiche auflisten, neue kommen also automatisch mit
  for (const col of await ref.listCollections()) {
    const snap = await col.get()
    data[col.id] = snap.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as object) }))
    count += snap.size
  }
  return { json: JSON.stringify(data, null, 2), count }
}
