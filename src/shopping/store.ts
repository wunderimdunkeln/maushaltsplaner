import { collection, doc, getDocs, increment, serverTimestamp, writeBatch } from 'firebase/firestore'
import { db } from '../firebase'
import { noteAdded } from '../notifications'
import { guessCategory, normalize, type CategoryId } from './categories'

/** Mehrere Artikel auf die Einkaufsliste setzen (Duplikate werden übersprungen). Gibt die Anzahl neuer Artikel zurück. */
export async function addShoppingItems(hid: string, names: string[], createdBy: string): Promise<number> {
  const itemsCol = collection(db, 'households', hid, 'shoppingItems')
  const historyCol = collection(db, 'households', hid, 'itemHistory')
  const [itemsSnap, historySnap] = await Promise.all([getDocs(itemsCol), getDocs(historyCol)])
  const existing = new Map(itemsSnap.docs.map((d) => [normalize(d.get('name') as string), d]))
  const known = new Map(historySnap.docs.map((d) => [d.id, d.get('category') as CategoryId]))

  const batch = writeBatch(db)
  let added = 0
  const seen = new Set<string>()
  for (const raw of names) {
    const name = raw.trim()
    const key = normalize(name)
    if (!name || seen.has(key)) continue
    seen.add(key)
    const ex = existing.get(key)
    if (ex && !ex.get('checked')) continue
    const historyId = key.replaceAll('/', '∕')
    const category = known.get(historyId) ?? guessCategory(name)
    if (ex) batch.update(ex.ref, { checked: false, createdAt: serverTimestamp() })
    else batch.set(doc(itemsCol), { name, category, checked: false, createdAt: serverTimestamp(), createdBy })
    batch.set(doc(historyCol, historyId), { name, category, count: increment(1) }, { merge: true })
    noteAdded(hid, name)
    added++
  }
  if (added) await batch.commit()
  return added
}
