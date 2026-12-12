import Icon from '../components/Icon'
import { collection, onSnapshot } from 'firebase/firestore'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../firebase'
import { useSession } from '../session'
import { cookedAgo, deleteRecipe, importFromUrl, saveRecipe } from './api'
import { useDeepLink } from '../deepLink'
import './cook.css'
import AddRecipe from './AddRecipe'
import BulkImport from './BulkImport'
import MealPlan from './MealPlan'
import WhatCanICook from './WhatCanICook'
import RecipeEditor from './RecipeEditor'
import RecipeView from './RecipeView'
import { emptyDraft, type Recipe, type RecipeDraft } from './types'
import { useBack } from '../backButton'

type View =
  | { mode: 'list' }
  | { mode: 'add' }
  | { mode: 'bulk'; drafts: RecipeDraft[] }
  | { mode: 'view'; id: string; factor?: number; fromPlan?: boolean; fromPantry?: boolean }
  | { mode: 'plan' }
  | { mode: 'pantry' }
  | { mode: 'edit'; id?: string; draft: RecipeDraft }

type RecipeSort = 'title' | 'longAgo' | 'recent'

type Props = { sharedUrl?: string; sharedText?: string; onSharedHandled?: () => void }

export default function Recipes({ sharedUrl, sharedText, onSharedHandled }: Props) {
  const { household, profile, user } = useSession()
  const hid = household!.id
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [view, setView] = useState<View>({ mode: 'list' })
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<string | null>(null)
  const [favOnly, setFavOnly] = useState(false)
  const [sort, setSortState] = useState<RecipeSort>(() => (localStorage.getItem('mhp-recipe-sort') as RecipeSort) || 'title')
  const setSort = (s: RecipeSort) => {
    setSortState(s)
    localStorage.setItem('mhp-recipe-sort', s)
  }
  const [url, setUrl] = useState('')
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')
  const [pastedText, setPastedText] = useState('')

  useEffect(
    () =>
      // Ohne orderBy, damit Firestore den Listener mit den Tab-Zählern teilt (Rezepte samt Fotos nur einmal laden)
      onSnapshot(collection(db, 'households', hid, 'recipes'), (snap) =>
        setRecipes(
          snap.docs
            .map((d) => ({ id: d.id, notes: '', ...d.data() }) as Recipe)
            .sort((a, b) => (a.title ?? '').localeCompare(b.title ?? '', 'de', { sensitivity: 'base' })),
        ),
      ),
    [hid],
  )

  async function runImport(link: string) {
    setError('')
    setImporting(true)
    try {
      const draft = await importFromUrl(link)
      if (!draft.ingredients.length && !draft.steps.length) {
        setError('Auf der Seite wurde kein vollständiges Rezept gefunden. Titel und Bild sind übernommen, den Rest kannst du ergänzen.')
      }
      setView({ mode: 'edit', draft })
      setUrl('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import fehlgeschlagen.')
      setView({ mode: 'add' })
    } finally {
      setImporting(false)
    }
  }

  // Über "Teilen" an die App geschickter Link
  useEffect(() => {
    if (!sharedUrl) return
    onSharedHandled?.()
    setUrl(sharedUrl)
    runImport(sharedUrl)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedUrl])

  // Über "Teilen" geschickter Rezepttext ohne Link (z. B. aus einer anderen Rezept-App)
  useEffect(() => {
    if (!sharedText) return
    onSharedHandled?.()
    setPastedText(sharedText)
    setView({ mode: 'add' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedText])

  const allCategories = useMemo(() => Array.from(new Set(recipes.flatMap((r) => r.categories))).sort(), [recipes])
  // Aus der Suche: #rezepte/<id> öffnet das Rezept
  useDeepLink('rezepte', (id) => setView({ mode: 'view', id }))
  // Zurück-Taste: wie die „‹ …“-Knöpfe der jeweiligen Ansicht
  useBack(view.mode !== 'list', () => {
    setError('')
    setHint('')
    if (view.mode === 'view' && view.fromPlan) setView({ mode: 'plan' })
    else if (view.mode === 'view' && view.fromPantry) setView({ mode: 'pantry' })
    else if (view.mode === 'edit' && view.id) setView({ mode: 'view', id: view.id })
    else setView({ mode: 'list' })
  })

  const shown = recipes.filter(
    (r) =>
      (!favOnly || r.favorite) &&
      (!filter || r.categories.includes(filter)) &&
      (!search.trim() ||
        r.title.toLowerCase().includes(search.toLowerCase()) ||
        r.ingredients.some((i) => i.toLowerCase().includes(search.toLowerCase()))),
  )
  // Nie gekochte Rezepte zählen bei „Lange nicht gekocht“ als ganz alt
  const byTitle = (a: Recipe, b: Recipe) => a.title.localeCompare(b.title, 'de')
  shown.sort((a, b) =>
    sort === 'longAgo'
      ? (a.lastCooked ?? '').localeCompare(b.lastCooked ?? '') || byTitle(a, b)
      : sort === 'recent'
        ? (b.lastCooked ?? '').localeCompare(a.lastCooked ?? '') || byTitle(a, b)
        : byTitle(a, b),
  )

  const back = (
    <button className="link back" onClick={() => { setView({ mode: 'list' }); setError(''); setHint('') }}>
      ‹ Alle Rezepte
    </button>
  )

  if (view.mode === 'view') {
    const recipe = recipes.find((r) => r.id === view.id)
    if (!recipe) return back
    const { id, ...draft } = recipe
    return (
      <div className="stack">
        {view.fromPlan ? (
          <button className="link back" onClick={() => setView({ mode: 'plan' })}>
            ‹ Wochenplan
          </button>
        ) : view.fromPantry ? (
          <button className="link back" onClick={() => setView({ mode: 'pantry' })}>
            ‹ Was kann ich kochen?
          </button>
        ) : (
          back
        )}
        <RecipeView
          key={`${id}-${view.factor ?? 1}`}
          recipe={recipe}
          initialFactor={view.factor}
          onEdit={() => setView({ mode: 'edit', id, draft })}
        />
      </div>
    )
  }

  if (view.mode === 'edit') {
    return (
      <div className="stack">
        {back}
        {error && <p className="error">{error}</p>}
        {hint && <p className="hint small">{hint}</p>}
        <RecipeEditor
          key={view.id ?? 'new'}
          initial={view.draft}
          allCategories={allCategories}
          onCancel={() => setView(view.id ? { mode: 'view', id: view.id } : { mode: 'list' })}
          onSave={async (draft) => {
            const id = await saveRecipe(hid, draft, view.id, profile?.displayName ?? user?.email ?? '')
            setError('')
            setHint('')
            setView({ mode: 'view', id })
          }}
          onAutoSave={view.id ? async (draft) => void (await saveRecipe(hid, draft, view.id)) : undefined}
          onDelete={
            view.id
              ? async () => {
                  if (!confirm('Rezept wirklich löschen?')) return
                  await deleteRecipe(hid, view.id!)
                  setView({ mode: 'list' })
                }
              : undefined
          }
        />
      </div>
    )
  }

  if (view.mode === 'pantry') {
    return (
      <div className="stack">
        {back}
        <WhatCanICook recipes={recipes} onOpen={(id) => setView({ mode: 'view', id, fromPantry: true })} />
      </div>
    )
  }

  if (view.mode === 'plan') {
    return (
      <div className="stack">
        {back}
        <MealPlan recipes={recipes} onOpen={(id, factor) => setView({ mode: 'view', id, factor, fromPlan: true })} />
      </div>
    )
  }

  if (view.mode === 'bulk') {
    return (
      <div className="stack">
        {back}
        <BulkImport
          drafts={view.drafts}
          existingTitles={recipes.map((r) => r.title)}
          onImport={async (drafts, onProgress) => {
            const by = profile?.displayName ?? user?.email ?? ''
            for (let i = 0; i < drafts.length; i++) {
              await saveRecipe(hid, drafts[i], undefined, by)
              onProgress(i + 1)
            }
          }}
          onDone={() => setView({ mode: 'list' })}
        />
      </div>
    )
  }

  if (view.mode === 'add') {
    return (
      <div className="stack">
        {back}
        <section className="card stack">
          <h2>Aus Link importieren</h2>
          <p className="muted small">Link zu einem Rezept einfügen, z. B. von Chefkoch, einem Foodblog oder einem Instagram-Post.</p>
          <form
            className="add-row inline"
            onSubmit={(e) => {
              e.preventDefault()
              runImport(url.trim())
            }}
          >
            <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
            <button className="primary" disabled={importing || !url.trim()}>
              {importing ? '…' : 'Laden'}
            </button>
          </form>
          {importing && <p className="muted small">Rezept wird gelesen …</p>}
          {error && <p className="error">{error}</p>}
        </section>
        <AddRecipe
          key={pastedText}
          initialText={pastedText}
          onDraft={(draft, h) => {
            setError('')
            setHint(h ?? '')
            setPastedText('')
            setView({ mode: 'edit', draft })
          }}
          onMany={(drafts) => {
            setPastedText('')
            setView({ mode: 'bulk', drafts })
          }}
        />
        <button onClick={() => { setHint(''); setView({ mode: 'edit', draft: emptyDraft() }) }}><Icon e="✏" /> Selbst eingeben</button>
      </div>
    )
  }

  return (
    <div className="stack">
      {importing && <p className="muted small">Geteiltes Rezept wird gelesen …</p>}
      <div className="add-row">
        <input placeholder="Rezepte oder Zutaten suchen" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="primary" aria-label="Rezept hinzufügen" onClick={() => { setError(''); setView({ mode: 'add' }) }}>
          +
        </button>
      </div>
      {recipes.length > 0 && (
        <div className="cook-row">
          <button className="plan-open" onClick={() => setView({ mode: 'plan' })}>
            <Icon e="📅" /> Wochenplan
          </button>
          <button className="plan-open" onClick={() => setView({ mode: 'pantry' })}>
            <Icon e="🥕" /> Was kann ich kochen?
          </button>
        </div>
      )}
      {recipes.length > 0 && (
        <div className="segmented compact" role="radiogroup" aria-label="Sortierung">
          {(
            [
              ['title', 'A–Z'],
              ['longAgo', 'Lange nicht gekocht'],
              ['recent', 'Zuletzt gekocht'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="radio" aria-checked={sort === id} className={sort === id ? 'active' : ''} onClick={() => setSort(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {(allCategories.length > 0 || recipes.some((r) => r.favorite)) && (
        <div className="chips scroll">
          <button className={filter === null && !favOnly ? 'chip active' : 'chip'} onClick={() => { setFilter(null); setFavOnly(false) }}>
            Alle
          </button>
          {recipes.some((r) => r.favorite) && (
            <button className={favOnly ? 'chip active' : 'chip'} onClick={() => setFavOnly(!favOnly)}>
              <Icon e="❤️" className="filled" /> Favoriten
            </button>
          )}
          {allCategories.map((c) => (
            <button key={c} className={filter === c ? 'chip active' : 'chip'} onClick={() => setFilter(filter === c ? null : c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      {recipes.length === 0 && (
        <p className="muted placeholder">
          Noch keine Rezepte. Tippe auf <b>+</b>, um eins per Link, Screenshot oder aus einer anderen App zu importieren.
        </p>
      )}
      <div className="recipe-grid">
        {shown.map((r) => (
          <button key={r.id} className="recipe-card" onClick={() => setView({ mode: 'view', id: r.id })}>
            {r.imageUrl ? (
              <img src={r.imageUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
            ) : (
              <div className="noimg"><Icon e="🍲" /></div>
            )}
            {r.favorite && <span className="fav" aria-label="Lieblingsrezept"><Icon e="❤️" className="filled" /></span>}
            <span className="t">{r.title}</span>
            {(r.totalTime || (sort !== 'title' && r.lastCooked)) && (
              <span className="muted small">
                {sort !== 'title' && r.lastCooked ? `gekocht ${cookedAgo(r.lastCooked)}` : r.totalTime}
              </span>
            )}
            {sort !== 'title' && !r.lastCooked && <span className="muted small">noch nie gekocht</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
