import { collection, doc, getDocs, increment, serverTimestamp, writeBatch } from 'firebase/firestore'
import { db } from '../firebase'
import { noteAdded } from '../notifications'
import { guessCategory, normalize, type CategoryId } from './categories'
import { packSuggestion } from './packages'
import { mergeQuantity, splitQuantity } from './quantity'

/**
 * Mengenfelder für eine Rezeptmenge: Gibt es eine übliche Packung, wird sie als Menge
 * vorgeschlagen ("1 × 1 kg") und die Rezeptmenge als "need" gemerkt ("400 g").
 */
function amountFields(name: string, need: string): { qty?: string; need?: string } {
  if (!need) return {}
  const pack = packSuggestion(name, need)
  return pack ? { qty: pack, need } : { qty: need }
}

/** Mehrere Artikel auf die Einkaufsliste setzen (Duplikate werden übersprungen). Gibt die Anzahl neuer Artikel zurück. */
export async function addShoppingItems(hid: string, names: string[], createdBy: string): Promise<number> {
  const itemsCol = collection(db, 'households', hid, 'shoppingItems')
  const historyCol = collection(db, 'households', hid, 'itemHistory')
  const [itemsSnap, historySnap] = await Promise.all([getDocs(itemsCol), getDocs(historyCol)])
  // Rezeptzutaten landen immer auf der Supermarkt-Liste (Artikel ohne Feld "list")
  const existing = new Map(
    itemsSnap.docs.filter((d) => (d.get('list') ?? 'main') === 'main').map((d) => [normalize(d.get('name') as string), d]),
  )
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
        const oldNeed = ex.get('need') as string | undefined
        const oldQty = ex.get('qty') as string | undefined
        // Rezeptmengen addieren und die Packungen neu berechnen; von Hand gesetzte Mengen nur ergänzen
        const fields = oldNeed || !oldQty ? amountFields(name, mergeQuantity(oldNeed, qty)) : { qty: mergeQuantity(oldQty, qty) }
        batch.update(ex.ref, fields)
        changed = true
      }
      continue
    }
    const historyId = key.replaceAll('/', '∕')
    const category = known.get(historyId) ?? guessCategory(name)
    const fields = amountFields(name, qty)
    if (ex) batch.update(ex.ref, { checked: false, qty: fields.qty ?? '', need: fields.need ?? '', createdAt: serverTimestamp() })
    else batch.set(doc(itemsCol), { name, ...fields, category, checked: false, createdAt: serverTimestamp(), createdBy })
    batch.set(doc(historyCol, historyId), { name, category, count: increment(1) }, { merge: true })
    noteAdded(hid, name)
    added++
  }
  if (added || changed) await batch.commit()
  return added
}
