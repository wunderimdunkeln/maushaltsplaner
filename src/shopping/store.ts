import { collection, doc, getDocs, increment, serverTimestamp, writeBatch } from 'firebase/firestore'
import { db } from '../firebase'
import { noteAdded } from '../notifications'
import { guessCategory, normalize, type CategoryId } from './categories'
import { mergeQuantity, splitQuantity } from './quantity'

/** Mehrere Artikel auf die Einkaufsliste setzen (Duplikate werden übersprungen). Gibt die Anzahl neuer Artikel zurück. */
export async function addShoppingItems(hid: string, names: string[], createdBy: string): Promise<number> {
  const itemsCol = collection(db, 'households', hid, 'shoppingItems')
  const historyCol = collection(db, 'households', hid, 'itemHistory')
  const [itemsSnap, historySnap] = await Promise.all([getDocs(itemsCol), getDocs(historyCol)])
  const existing = new Map(itemsSnap.docs.map((d) => [normalize(d.get('name') as string), d]))
  const known = new Map(historySnap.docs.map((d) => [d.id, d.get('category') as CategoryId]))

  // Zutaten zusammenfassen: "200 g Mehl" + "100 g Mehl" → Mehl, 300 g
  const wanted = new Map<string, { name: string; qty: string }>()
  for (const raw of names) {
    const { name, qty } = splitQuantity(raw)
    if (!name) continue
    const key = normalize(name)
    const prev = wanted.get(key)
    wanted.set(key, prev ? { name: prev.name, qty: mergeQuantity(prev.qty, qty) } : { name, qty })
  }

  const batch = writeBatch(db)
  let added = 0
  let changed = false
  for (const [key, { name, qty }] of wanted) {
    const ex = existing.get(key)
    if (ex && !ex.get('checked')) {
      // Steht schon drauf: nur die Menge ergänzen
      if (qty) {
        batch.update(ex.ref, { qty: mergeQuantity(ex.get('qty') as string | undefined, qty) })
        changed = true
      }
      continue
    }
    const historyId = key.replaceAll('/', '∕')
    const category = known.get(historyId) ?? guessCategory(name)
    if (ex) batch.update(ex.ref, { checked: false, qty, createdAt: serverTimestamp() })
    else batch.set(doc(itemsCol), { name, ...(qty && { qty }), category, checked: false, createdAt: serverTimestamp(), createdBy })
    batch.set(doc(historyCol, historyId), { name, category, count: increment(1) }, { merge: true })
    noteAdded(hid, name)
    added++
  }
  if (added || changed) await batch.commit()
  return added
}
