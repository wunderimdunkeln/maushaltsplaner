import Icon from '../components/Icon'
import { useState } from 'react'
import { useSession } from '../session'
import { addShoppingItems } from '../shopping/store'
import { addDays, addToPlan, dayLabel, todayISO } from './planStore'
import { baseServings, formatNum, scaleIngredient } from './scale'
import type { Recipe } from './types'
import CookMode from './CookMode'
import { cookedAgo, markCooked, setFavorite } from './api'
import './cook.css'
import { useBack } from '../backButton'

type Props = { recipe: Recipe; onEdit: () => void; initialFactor?: number }

export default function RecipeView({ recipe, onEdit, initialFactor = 1 }: Props) {
  const { household, profile, user } = useSession()
  // Portionen: Hat das Rezept eine Portionenzahl, wird in Portionen gerechnet, sonst mit einem Faktor (×½, ×2 …)
  const base = baseServings(recipe.servings)
  const [amount, setAmount] = useState(() => (base ? Math.max(1, Math.round(base * initialFactor)) : initialFactor))
  const factor = base ? amount / base : amount
  const step = base ? 1 : 0.5
  const ingredients = recipe.ingredients.map((i) => scaleIngredient(i, factor))
  const [planOpen, setPlanOpen] = useState(false)
  const [planInfo, setPlanInfo] = useState('')
  const [selected, setSelected] = useState<Set<number>>(() => new Set(recipe.ingredients.map((_, i) => i)))
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooking, setCooking] = useState(false)
  useBack(cooking, () => setCooking(false))
  const [cookedInfo, setCookedInfo] = useState('')
  const today = new Date().toLocaleDateString('sv-SE')
  const cookedToday = recipe.lastCooked === today

  async function cooked() {
    try {
      await markCooked(household!.id, recipe.id)
      setCookedInfo('Als heute gekocht gemerkt.')
    } catch {
      setCookedInfo('Das hat nicht geklappt. Bitte nochmal versuchen.')
    }
  }

  const toggle = (i: number) => {
    const next = new Set(selected)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    setSelected(next)
  }

  async function addToList() {
    setBusy(true)
    try {
      const names = ingredients.filter((_, i) => selected.has(i))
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

  async function plan(date: string) {
    setPlanOpen(false)
    try {
      await addToPlan(
        household!.id,
        { date, recipeId: recipe.id, title: recipe.title, factor, portions: base ? amount : null },
        profile?.displayName ?? user?.email ?? '',
      )
      setPlanInfo(`Für ${dayLabel(date, true)} eingeplant.`)
    } catch {
      setPlanInfo('Das hat nicht geklappt. Bitte nochmal versuchen.')
    }
  }

  return (
    <article className="stack">
      {recipe.imageUrl && <img className="recipe-hero" src={recipe.imageUrl} alt="" referrerPolicy="no-referrer" />}
      <div className="recipe-head">
      <div>
        <h1 className="recipe-title">{recipe.title}</h1>
        <p className="muted small">
          {[base ? null : recipe.servings && `${recipe.servings} Portionen`, recipe.totalTime].filter(Boolean).join(' · ')}
        </p>
        {recipe.lastCooked && (
          <p className="muted small">
            Zuletzt gekocht {cookedAgo(recipe.lastCooked)}
            {(recipe.cookCount ?? 0) > 1 ? ` · ${recipe.cookCount}× gekocht` : ''}
          </p>
        )}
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
        <button
          className="fav-btn"
          aria-label={recipe.favorite ? 'Kein Lieblingsrezept mehr' : 'Als Lieblingsrezept merken'}
          aria-pressed={!!recipe.favorite}
          onClick={() => setFavorite(household!.id, recipe.id, !recipe.favorite).catch(() => {})}
        >
          <Icon e={recipe.favorite ? '❤️' : '🤍'} className={recipe.favorite ? 'filled' : ''} />
        </button>
      </div>
      {recipe.description && <p>{recipe.description}</p>}

      <div className="cook-row">
        {recipe.steps.length > 0 && (
          <button className="primary" onClick={() => setCooking(true)}>
            <Icon e="👨‍🍳" /> Kochmodus
          </button>
        )}
        <button disabled={cookedToday} onClick={cooked}>
          {cookedToday ? 'Heute gekocht ✓' : '✓ Heute gekocht'}
        </button>
      </div>
      {cookedInfo && <p className="small">{cookedInfo}</p>}
      {cooking && (
        <CookMode
          title={recipe.title}
          steps={recipe.steps}
          ingredients={ingredients}
          onClose={() => setCooking(false)}
          onCooked={cookedToday ? () => {} : cooked}
        />
      )}

      <div className="plan-row">
        <button onClick={() => setPlanOpen(!planOpen)}><Icon e="📅" /> In den Wochenplan</button>
        {planOpen && (
          <div className="chips">
            {Array.from({ length: 7 }, (_, i) => addDays(todayISO(), i)).map((d) => (
              <button key={d} className="chip" onClick={() => plan(d)}>
                {dayLabel(d)}
              </button>
            ))}
          </div>
        )}
        {planInfo && <p className="small">{planInfo}</p>}
      </div>

      {recipe.ingredients.length > 0 && (
        <section className="card stack">
          <div className="group-head">
            <h2>Zutaten</h2>
            <div className="stepper" aria-label="Menge">
              <button aria-label="Weniger" disabled={amount <= step} onClick={() => setAmount(amount - step)}>
                −
              </button>
              <span>{base ? `${amount} ${amount === 1 ? 'Portion' : 'Portionen'}` : `×${formatNum(amount)}`}</span>
              <button aria-label="Mehr" onClick={() => setAmount(amount + step)}>
                +
              </button>
            </div>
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
            {ingredients.map((ing, i) => (
              <li key={i} onClick={() => toggle(i)} className={selected.has(i) ? '' : 'off'}>
                <span className="box">{selected.has(i) ? '✓' : ''}</span>
                {ing}
              </li>
            ))}
          </ul>
          <button className="primary" disabled={busy || selected.size === 0} onClick={addToList}>
            <Icon e="🛒" /> {selected.size} {selected.size === 1 ? 'Zutat' : 'Zutaten'} auf die Einkaufsliste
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
      <button onClick={onEdit}><Icon e="✏" /> Bearbeiten</button>
    </article>
  )
}
