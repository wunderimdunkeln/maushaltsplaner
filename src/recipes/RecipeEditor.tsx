import Icon from '../components/Icon'
import { useRef, useState } from 'react'
import { shrinkImage } from './images'
import { SaveStatus, useAutoSave } from '../components/autosave'
import { DEFAULT_CATEGORIES, type RecipeDraft } from './types'

type Props = {
  initial: RecipeDraft
  allCategories: string[]
  onSave: (draft: RecipeDraft) => Promise<void>
  /** Bei bestehenden Rezepten: jede Änderung direkt speichern */
  onAutoSave?: (draft: RecipeDraft) => Promise<void>
  onCancel: () => void
  onDelete?: () => void
}

const toLines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)

export default function RecipeEditor({ initial, allCategories, onSave, onAutoSave, onCancel, onDelete }: Props) {
  const [d, setD] = useState(initial)
  const [ingredients, setIngredients] = useState(initial.ingredients.join('\n'))
  const [steps, setSteps] = useState(initial.steps.join('\n'))
  const [newCat, setNewCat] = useState('')
  const [busy, setBusy] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const photoInput = useRef<HTMLInputElement>(null)
  const isPhoto = d.imageUrl.startsWith('data:')
  const set = <K extends keyof RecipeDraft>(k: K, v: RecipeDraft[K]) => setD({ ...d, [k]: v })

  const cats = Array.from(new Set([...DEFAULT_CATEGORIES, ...allCategories, ...d.categories]))
  const toggleCat = (c: string) =>
    set('categories', d.categories.includes(c) ? d.categories.filter((x) => x !== c) : [...d.categories, c])

  async function pickPhoto(file: File | undefined) {
    if (!file) return
    setPhotoBusy(true)
    try {
      setD((prev) => ({ ...prev, imageUrl: '' }))
      const url = await shrinkImage(file)
      setD((prev) => ({ ...prev, imageUrl: url }))
    } catch {
      alert('Das Foto konnte nicht geladen werden.')
    } finally {
      setPhotoBusy(false)
      if (photoInput.current) photoInput.current.value = ''
    }
  }

  const finalDraft = (): RecipeDraft => ({ ...d, title: d.title.trim(), ingredients: toLines(ingredients), steps: toLines(steps) })
  const { state: saveState } = useAutoSave(onAutoSave && d.title.trim() && !photoBusy ? finalDraft() : null, onAutoSave)

  async function save() {
    setBusy(true)
    try {
      await onSave(finalDraft())
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      {d.imageUrl && <img className="recipe-hero" src={d.imageUrl} alt="" referrerPolicy="no-referrer" />}
      <label className="field">
        Titel
        <input value={d.title} onChange={(e) => set('title', e.target.value)} placeholder="z. B. Spaghetti Carbonara" />
      </label>
      <div className="field">
        Bild (optional)
        <input ref={photoInput} type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} />
        <div className="add-row inline">
          <button type="button" disabled={photoBusy} onClick={() => photoInput.current?.click()}>
            {photoBusy ? '…' : <><Icon e="📷" /> {d.imageUrl ? 'Anderes Foto' : 'Foto wählen'}</>}
          </button>
          {d.imageUrl && (
            <button type="button" onClick={() => set('imageUrl', '')}>
              Entfernen
            </button>
          )}
        </div>
        {!isPhoto && (
          <input value={d.imageUrl} onChange={(e) => set('imageUrl', e.target.value)} placeholder="oder Bild-Link: https://…" />
        )}
      </div>
      <div className="row2">
        <label className="field">
          Portionen
          <input value={d.servings} onChange={(e) => set('servings', e.target.value)} placeholder="4" />
        </label>
        <label className="field">
          Zeit
          <input value={d.totalTime} onChange={(e) => set('totalTime', e.target.value)} placeholder="30 Min." />
        </label>
      </div>

      <div className="field">
        Kategorien
        <div className="chips">
          {cats.map((c) => (
            <button key={c} type="button" className={d.categories.includes(c) ? 'chip active' : 'chip'} onClick={() => toggleCat(c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="add-row inline">
          <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Neue Kategorie" />
          <button
            type="button"
            disabled={!newCat.trim()}
            onClick={() => {
              if (!d.categories.includes(newCat.trim())) set('categories', [...d.categories, newCat.trim()])
              setNewCat('')
            }}
          >
            +
          </button>
        </div>
      </div>

      <label className="field">
        Zutaten (eine pro Zeile)
        <textarea rows={8} value={ingredients} onChange={(e) => setIngredients(e.target.value)} placeholder={'200 g Spaghetti\n2 Eier'} />
      </label>
      <label className="field">
        Zubereitung (ein Schritt pro Zeile)
        <textarea rows={8} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </label>
      <label className="field">
        Notizen
        <textarea rows={3} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
      </label>

      {onAutoSave ? (
        <>
          <SaveStatus state={saveState} invalid={d.title.trim() ? undefined : 'Ohne Titel wird nicht gespeichert'} />
          <button className="primary" onClick={onCancel}>
            Fertig
          </button>
        </>
      ) : (
        <>
          <button className="primary" disabled={busy || !d.title.trim()} onClick={save}>
            Speichern
          </button>
          <button onClick={onCancel}>Abbrechen</button>
        </>
      )}
      {onDelete && (
        <button className="danger-btn" onClick={onDelete}>
          Rezept löschen
        </button>
      )}
    </div>
  )
}
