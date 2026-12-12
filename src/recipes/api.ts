import { addDoc, collection, deleteDoc, doc, increment, serverTimestamp, updateDoc } from 'firebase/firestore'
import { auth, db } from '../firebase'
import { noteRecipe } from '../notifications'
import { shrinkBase64 } from './images'
import { parseRecipeText } from './textParser'
import { emptyDraft, type RecipeDraft } from './types'

const col = (hid: string) => collection(db, 'households', hid, 'recipes')

export async function importFromUrl(url: string): Promise<RecipeDraft> {
  const user = auth.currentUser
  if (!user) throw new Error('Nicht angemeldet.')
  const res = await fetch('/api/import-recipe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ url }),
  })
  const data = await res.json().catch(() => ({ error: `Fehler ${res.status}` }))
  if (!res.ok) throw new Error(data.error ?? `Fehler ${res.status}`)
  // Instagram: Der Server liefert die Bildunterschrift, daraus wird hier ein Rezept
  if (typeof data.caption === 'string') {
    const caption = data.caption
      .split('\n')
      .filter((l: string) => !/link in (meiner |der )?bio|klicke? auf den link|vollständige rezept/i.test(l))
      .join('\n')
    const draft = parseRecipeText(caption)
    // "Joghurtkuchen Rezept in 2 Minuten …" → "Joghurtkuchen"
    const title = draft.title.replace(/\s+(rezept|recipe)\b.*$/i, '').trim() || draft.title
    return {
      ...draft,
      title: title || (data.author ? `Rezept von ${data.author}` : 'Rezept von Instagram'),
      notes: [draft.notes, data.author ? `Von @${data.author} auf Instagram` : ''].filter(Boolean).join('\n'),
      sourceUrl: data.sourceUrl ?? url,
      imageUrl: await shrinkBase64(data.imageBase64),
    }
  }
  return { ...emptyDraft(), ...data }
}

export async function saveRecipe(hid: string, fullDraft: RecipeDraft, id?: string, createdBy?: string) {
  // Favorit und „gekocht“ werden nur über die eigenen Knöpfe geändert, nie beim Bearbeiten überschrieben
  const { favorite: _f, lastCooked: _l, cookCount: _c, ...draft } = fullDraft
  if (id) {
    await updateDoc(doc(col(hid), id), { ...draft, updatedAt: serverTimestamp() })
    return id
  }
  const ref = await addDoc(col(hid), { ...draft, createdAt: serverTimestamp(), createdBy: createdBy ?? '' })
  noteRecipe(hid, draft.title)
  return ref.id
}

export const setFavorite = (hid: string, id: string, favorite: boolean) => updateDoc(doc(col(hid), id), { favorite })

/** Heute gekocht: Datum merken und mitzählen */
export function markCooked(hid: string, id: string) {
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return updateDoc(doc(col(hid), id), { lastCooked: today, cookCount: increment(1) })
}

/** "heute", "gestern", "vor 5 Tagen", "vor 3 Wochen", "vor 2 Monaten" */
export function cookedAgo(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  const now = new Date()
  const days = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(y, m - 1, d).getTime()) / 86_400_000,
  )
  if (days <= 0) return 'heute'
  if (days === 1) return 'gestern'
  if (days < 14) return `vor ${days} Tagen`
  if (days < 60) return `vor ${Math.round(days / 7)} Wochen`
  if (days < 365 * 2) return `vor ${Math.round(days / 30)} Monaten`
  return `vor ${Math.round(days / 365)} Jahren`
}

export const deleteRecipe = (hid: string, id: string) => deleteDoc(doc(col(hid), id))

/** Findet einen Link in geteiltem Text (z. B. "Schau mal: https://…") */
export function extractUrl(text: string): string {
  return text.match(/https?:\/\/[^\s"'<>]+/)?.[0] ?? ''
}
