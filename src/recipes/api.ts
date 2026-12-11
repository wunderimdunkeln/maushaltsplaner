import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore'
import { auth, db } from '../firebase'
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
  return { ...emptyDraft(), ...data }
}

export async function saveRecipe(hid: string, draft: RecipeDraft, id?: string, createdBy?: string) {
  if (id) {
    await updateDoc(doc(col(hid), id), { ...draft, updatedAt: serverTimestamp() })
    return id
  }
  const ref = await addDoc(col(hid), { ...draft, createdAt: serverTimestamp(), createdBy: createdBy ?? '' })
  return ref.id
}

export const deleteRecipe = (hid: string, id: string) => deleteDoc(doc(col(hid), id))

/** Findet einen Link in geteiltem Text (z. B. "Schau mal: https://…") */
export function extractUrl(text: string): string {
  return text.match(/https?:\/\/[^\s"'<>]+/)?.[0] ?? ''
}
