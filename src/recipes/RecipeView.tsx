import { useState } from 'react'
import { useSession } from '../session'
import { addShoppingItems } from '../shopping/store'
import type { Recipe } from './types'

export default function RecipeView({ recipe, onEdit }: { recipe: Recipe; onEdit: () => void }) {
  const { household, profile, user } = useSession()
  const [selected, setSelected] = useState<Set<number>>(() => new Set(recipe.ingredients.map((_, i) => i)))
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  const toggle = (i: number) => {
    const next = new Set(selected)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    setSelected(next)
  }

  async function addToList() {
    setBusy(true)
    try {
      const names = recipe.ingredients.filter((_, i) => selected.has(i))
      const n = await addShoppingItems(household!.id, names, profile?.displayName ?? user?.email ?? '')
      const skipped = names.length - n
      setInfo(
        `${n === 1 ? '1 Zutat' : `${n} Zutaten`} auf die Einkaufsliste gesetzt` +
          (skipped > 0 ? `, ${skipped} standen schon drauf.` : '.'),
      )
    } catch {
      setInfo('Das hat nicht geklappt. Bitte nochmal versuchen.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="stack">
      {recipe.imageUrl && <img className="recipe-hero" src={recipe.imageUrl} alt="" referrerPolicy="no-referrer" />}
      <div>
        <h1 className="recipe-title">{recipe.title}</h1>
        <p className="muted small">
          {[recipe.servings && `${recipe.servings} Portionen`, recipe.totalTime].filter(Boolean).join(' · ')}
        </p>
        {recipe.categories.length > 0 && (
          <div className="chips">
            {recipe.categories.map((c) => (
              <span key={c} className="chip static">
                {c}
              </span>
            ))}
          </div>
        )}
      </div>
      {recipe.description && <p>{recipe.description}</p>}

      {recipe.ingredients.length > 0 && (
        <section className="card stack">
          <div className="group-head">
            <h2>Zutaten</h2>
            <button
              className="link small"
              onClick={() =>
                setSelected(selected.size === recipe.ingredients.length ? new Set() : new Set(recipe.ingredients.map((_, i) => i)))
              }
            >
              {selected.size === recipe.ingredients.length ? 'Keine' : 'Alle'}
            </button>
          </div>
          <ul className="ingredients">
            {recipe.ingredients.map((ing, i) => (
              <li key={i} onClick={() => toggle(i)} className={selected.has(i) ? '' : 'off'}>
                <span className="box">{selected.has(i) ? '✓' : ''}</span>
                {ing}
              </li>
            ))}
          </ul>
          <button className="primary" disabled={busy || selected.size === 0} onClick={addToList}>
            🛒 {selected.size} {selected.size === 1 ? 'Zutat' : 'Zutaten'} auf die Einkaufsliste
          </button>
          {info && <p className="small">{info}</p>}
        </section>
      )}

      {recipe.steps.length > 0 && (
        <section className="card stack">
          <h2>Zubereitung</h2>
          <ol className="steps">
            {recipe.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </section>
      )}

      {recipe.notes && (
        <section className="card stack">
          <h2>Notizen</h2>
          <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{recipe.notes}</p>
        </section>
      )}

      {recipe.sourceUrl && (
        <a className="small" href={recipe.sourceUrl} target="_blank" rel="noreferrer">
          Originalrezept öffnen ↗
        </a>
      )}
      <button onClick={onEdit}>✏️ Bearbeiten</button>
    </article>
  )
}
