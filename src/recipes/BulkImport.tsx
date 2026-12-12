import Icon from '../components/Icon'
import { useState } from 'react'
import type { RecipeDraft } from './types'

type Props = {
  drafts: RecipeDraft[]
  existingTitles: string[]
  onImport: (drafts: RecipeDraft[], onProgress: (done: number) => void) => Promise<void>
  onDone: () => void
}

const norm = (t: string) => t.trim().toLowerCase()

export default function BulkImport({ drafts, existingTitles, onImport, onDone }: Props) {
  const existing = new Set(existingTitles.map(norm))
  // Rezepte, die es schon gibt, sind erstmal abgewählt
  const [selected, setSelected] = useState(() => new Set(drafts.map((d, i) => (existing.has(norm(d.title)) ? -1 : i))))
  const [done, setDone] = useState<number | null>(null)
  const [error, setError] = useState('')

  const toggle = (i: number) => {
    const next = new Set(selected)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    setSelected(next)
  }
  const chosen = drafts.filter((_, i) => selected.has(i))
  const allOn = chosen.length === drafts.length

  async function run() {
    setError('')
    setDone(0)
    try {
      await onImport(chosen, setDone)
      onDone()
    } catch (e) {
      console.error(e)
      setError('Beim Speichern ist etwas schiefgegangen. Bereits gespeicherte Rezepte bleiben erhalten.')
      setDone(null)
    }
  }

  return (
    <section className="card stack">
      <h2>{drafts.length} Rezepte gefunden</h2>
      <button className="link small" onClick={() => setSelected(new Set(allOn ? [] : drafts.map((_, i) => i)))}>
        {allOn ? 'Keins auswählen' : 'Alle auswählen'}
      </button>
      <ul className="bulk-list">
        {drafts.map((d, i) => (
          <li key={i}>
            <label>
              <input type="checkbox" checked={selected.has(i)} onChange={() => toggle(i)} />
              {d.imageUrl ? <img src={d.imageUrl} alt="" referrerPolicy="no-referrer" /> : <span className="noimg"><Icon e="🍲" /></span>}
              <span>
                {d.title}
                {existing.has(norm(d.title)) && <span className="muted small"> · schon vorhanden</span>}
                <br />
                <span className="muted small">
                  {d.ingredients.length} Zutaten · {d.steps.length} Schritte
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!chosen.length || done !== null} onClick={run}>
        {done !== null ? `Speichere … ${done}/${chosen.length}` : chosen.length === 1 ? '1 Rezept übernehmen' : `${chosen.length} Rezepte übernehmen`}
      </button>
    </section>
  )
}
