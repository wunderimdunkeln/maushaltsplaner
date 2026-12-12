import Icon from '../components/Icon'
import { onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { useEffect, useMemo, useState } from 'react'
import { useSession } from '../session'
import { addShoppingItems } from '../shopping/store'
import { addDays, addToPlan, dayLabel, planCol, removeFromPlan, todayISO, weekStart, type PlanEntry } from './planStore'
import { baseServings, scaleIngredient } from './scale'
import type { Recipe } from './types'
import { useBack } from '../backButton'

type Props = { recipes: Recipe[]; onOpen: (recipeId: string, factor: number) => void }

export default function MealPlan({ recipes, onOpen }: Props) {
  const { household, profile, user } = useSession()
  const hid = household!.id
  const by = profile?.displayName ?? user?.email ?? ''
  const today = todayISO()
  const [start, setStart] = useState(() => weekStart(today))
  const end = addDays(start, 6)
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(start, i)), [start])
  const [entries, setEntries] = useState<PlanEntry[]>([])
  const [picking, setPicking] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [shopping, setShopping] = useState<{ names: string[]; selected: Set<number> } | null>(null)
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  useBack(!!picking, () => setPicking(null))
  useBack(!!shopping, () => setShopping(null))

  useEffect(
    () =>
      onSnapshot(query(planCol(hid), where('date', '>=', start), where('date', '<=', end), orderBy('date')), (snap) =>
        setEntries(snap.docs.map((d) => ({ id: d.id, factor: 1, portions: null, ...d.data() }) as PlanEntry)),
      ),
    [hid, start, end],
  )

  const byId = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes])
  const label = (e: PlanEntry) => {
    const r = byId.get(e.recipeId)
    return e.portions && r && baseServings(r.servings) ? ` · ${e.portions} P.` : e.factor !== 1 ? ` · ×${e.factor}` : ''
  }

  async function pick(recipe: Recipe) {
    const date = picking!
    setPicking(null)
    setSearch('')
    await addToPlan(hid, { date, recipeId: recipe.id, title: recipe.title, factor: 1, portions: baseServings(recipe.servings) }, by)
  }

  // Zutaten aller Gerichte ab heute in dieser Woche sammeln (gleiche Zeilen nur einmal)
  function collectIngredients() {
    const names: string[] = []
    for (const e of entries) {
      if (e.date < today) continue
      const r = byId.get(e.recipeId)
      if (!r) continue
      for (const ing of r.ingredients) {
        const scaled = scaleIngredient(ing, e.factor)
        if (!names.includes(scaled)) names.push(scaled)
      }
    }
    setInfo('')
    setShopping({ names, selected: new Set(names.map((_, i) => i)) })
  }

  async function addSelected() {
    if (!shopping) return
    setBusy(true)
    try {
      const names = shopping.names.filter((_, i) => shopping.selected.has(i))
      const n = await addShoppingItems(hid, names, by)
      const skipped = names.length - n
      setInfo(`${n === 1 ? '1 Zutat' : `${n} Zutaten`} auf die Einkaufsliste gesetzt` + (skipped > 0 ? `, ${skipped} standen schon drauf.` : '.'))
      setShopping(null)
    } catch {
      setInfo('Das hat nicht geklappt. Bitte nochmal versuchen.')
    } finally {
      setBusy(false)
    }
  }

  if (picking) {
    const q = search.trim().toLowerCase()
    const list = recipes.filter((r) => !q || r.title.toLowerCase().includes(q))
    return (
      <div className="stack">
        <button className="link back" onClick={() => setPicking(null)}>
          ‹ Zurück zum Wochenplan
        </button>
        <h2>Gericht für {dayLabel(picking, true)}</h2>
        <input placeholder="Rezept suchen" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        <ul className="list card">
          {list.map((r) => (
            <li key={r.id} className="item">
              <span className="name" onClick={() => pick(r)}>
                {r.title}
              </span>
            </li>
          ))}
          {list.length === 0 && <li className="item muted">Kein Rezept gefunden.</li>}
        </ul>
      </div>
    )
  }

  if (shopping) {
    const { names, selected } = shopping
    const toggle = (i: number) => {
      const next = new Set(selected)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      setShopping({ names, selected: next })
    }
    return (
      <div className="stack">
        <button className="link back" onClick={() => setShopping(null)}>
          ‹ Zurück zum Wochenplan
        </button>
        <section className="card stack">
          <h2>Zutaten für die Woche</h2>
          <p className="muted small">Was ihr schon zu Hause habt, einfach abwählen.</p>
          <ul className="ingredients">
            {names.map((n, i) => (
              <li key={i} onClick={() => toggle(i)} className={selected.has(i) ? '' : 'off'}>
                <span className="box">{selected.has(i) ? '✓' : ''}</span>
                {n}
              </li>
            ))}
          </ul>
          <button className="primary" disabled={busy || selected.size === 0} onClick={addSelected}>
            <Icon e="🛒" /> {selected.size} {selected.size === 1 ? 'Zutat' : 'Zutaten'} auf die Einkaufsliste
          </button>
        </section>
      </div>
    )
  }

  const thisWeek = start === weekStart(today)
  const upcoming = entries.filter((e) => e.date >= today && byId.get(e.recipeId)?.ingredients.length).length
  return (
    <div className="stack">
      <div className="week-nav">
        <button className="icon-btn" aria-label="Vorige Woche" onClick={() => setStart(addDays(start, -7))}>
          ‹
        </button>
        <button className="link" onClick={() => setStart(weekStart(today))}>
          {thisWeek ? 'Diese Woche' : `${dayLabel(start)} – ${dayLabel(end)}`}
        </button>
        <button className="icon-btn" aria-label="Nächste Woche" onClick={() => setStart(addDays(start, 7))}>
          ›
        </button>
      </div>
      <ul className="list card">
        {days.map((d) => {
          const meals = entries.filter((e) => e.date === d)
          return (
            <li key={d} className={`plan-day ${d < today ? 'past' : ''} ${d === today ? 'today' : ''}`}>
              <span className="plan-date">{dayLabel(d)}</span>
              <div className="plan-meals">
                {meals.map((e) => (
                  <div key={e.id} className="plan-meal">
                    <span className="name" onClick={() => byId.has(e.recipeId) && onOpen(e.recipeId, e.factor)}>
                      {byId.get(e.recipeId)?.title ?? e.title}
                      <span className="muted small">{label(e)}</span>
                    </span>
                    <button className="icon-btn" aria-label="Aus dem Plan nehmen" onClick={() => removeFromPlan(hid, e.id)}>
                      ✕
                    </button>
                  </div>
                ))}
                <button className="link small" onClick={() => setPicking(d)}>
                  + Gericht
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      <button className="primary" disabled={upcoming === 0} onClick={collectIngredients}>
        <Icon e="🛒" /> Zutaten auf die Einkaufsliste
      </button>
      {upcoming === 0 && <p className="muted small">Plane Gerichte ab heute ein, dann kannst du ihre Zutaten mit einem Tipp auf die Liste setzen.</p>}
      {info && <p className="small">{info}</p>}
    </div>
  )
}
