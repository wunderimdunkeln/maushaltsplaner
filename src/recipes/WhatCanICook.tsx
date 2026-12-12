import { useMemo, useState } from 'react'
import Icon from '../components/Icon'
import { useSession } from '../session'
import { addShoppingItems } from '../shopping/store'
import { ingredientSuggestions, matchRecipes, norm } from './pantryMatch'
import type { Recipe } from './types'

const KEY = 'mhp-have'
const load = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** „Was kann ich kochen?“: vorhandene Zutaten eingeben, passende Rezepte sehen */
export default function WhatCanICook({ recipes, onOpen }: { recipes: Recipe[]; onOpen: (id: string) => void }) {
  const { household, profile, user } = useSession()
  const [have, setHaveState] = useState<string[]>(load)
  const [text, setText] = useState('')
  const [staples, setStaples] = useState(() => localStorage.getItem('mhp-have-staples') !== 'off')
  const [info, setInfo] = useState<Record<string, string>>({})
  const setHave = (next: string[]) => {
    setHaveState(next)
    localStorage.setItem(KEY, JSON.stringify(next))
  }

  const add = (raw: string) => {
    const parts = raw
      .split(/[,;\n]/)
      .map((p) => p.trim())
      .filter(Boolean)
    const next = [...have]
    for (const p of parts) if (!next.some((h) => norm(h) === norm(p))) next.push(p)
    setHave(next)
    setText('')
  }

  const allSuggestions = useMemo(() => ingredientSuggestions(recipes), [recipes])
  const suggestions = useMemo(() => {
    const q = norm(text)
    const taken = new Set(have.map(norm))
    return allSuggestions.filter((s) => !taken.has(norm(s)) && (!q || norm(s).includes(q))).slice(0, q ? 6 : 10)
  }, [text, have, allSuggestions])
  const results = useMemo(() => matchRecipes(recipes, have, staples), [recipes, have, staples])

  async function buyMissing(r: Recipe, lines: string[]) {
    try {
      const n = await addShoppingItems(household!.id, lines, profile?.displayName ?? user?.email ?? '')
      setInfo({ ...info, [r.id]: n ? `${n === 1 ? '1 Zutat' : `${n} Zutaten`} auf die Einkaufsliste gesetzt.` : 'Steht schon alles auf der Liste.' })
    } catch {
      setInfo({ ...info, [r.id]: 'Das hat nicht geklappt. Bitte nochmal versuchen.' })
    }
  }

  return (
    <div className="stack">
      <section className="card stack">
        <h2>Was habt ihr da?</h2>
        <form
          className="add-row inline"
          onSubmit={(e) => {
            e.preventDefault()
            add(text)
          }}
        >
          <input
            placeholder="z. B. Tomaten, Nudeln, Eier"
            value={text}
            onChange={(e) => setText(e.target.value)}
            enterKeyHint="done"
            autoComplete="off"
          />
          <button className="primary" disabled={!text.trim()} aria-label="Zutat hinzufügen">
            +
          </button>
        </form>
        {have.length > 0 && (
          <div className="chips">
            {have.map((h) => (
              <button key={h} className="chip active" aria-label={`${h} entfernen`} onClick={() => setHave(have.filter((x) => x !== h))}>
                {h} ✕
              </button>
            ))}
            <button className="link small" onClick={() => setHave([])}>
              Alle entfernen
            </button>
          </div>
        )}
        {suggestions.length > 0 && (
          <>
            <p className="muted small" style={{ margin: 0 }}>
              {text ? 'Vorschläge' : 'Häufig in euren Rezepten'}
            </p>
            <div className="chips">
              {suggestions.map((s) => (
                <button key={s} className="chip" onClick={() => add(s)}>
                  + {s}
                </button>
              ))}
            </div>
          </>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={staples}
            onChange={(e) => {
              setStaples(e.target.checked)
              localStorage.setItem('mhp-have-staples', e.target.checked ? 'on' : 'off')
            }}
          />
          <span className="small">Salz, Pfeffer, Öl, Mehl, Zucker und Butter sind da</span>
        </label>
      </section>

      {have.length === 0 && <p className="muted placeholder">Tippe ein, was im Kühlschrank oder Vorrat ist. Passende Rezepte erscheinen dann hier.</p>}
      {have.length > 0 && results.length === 0 && <p className="muted placeholder">Kein Rezept braucht diese Zutaten.</p>}

      {results.map(({ recipe: r, have: used, missing, missingLines }) => (
        <section key={r.id} className="card stack can-cook">
          <button className="can-cook-head" onClick={() => onOpen(r.id)}>
            {r.imageUrl ? <img src={r.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="noimg"><Icon e="🍲" /></span>}
            <span>
              <span className="t">
                {r.favorite && <><Icon e="❤️" className="filled" />{' '}</>}
                {r.title}
              </span>
              <span className={missing.length === 0 ? 'small ok' : 'small muted'}>
                {missing.length === 0 ? 'Alles da!' : `Fehlt: ${missing.length === 1 ? '1 Zutat' : `${missing.length} Zutaten`}`}
              </span>
            </span>
          </button>
          <p className="small" style={{ margin: 0 }}>
            <span className="muted">Verbraucht: </span>
            {used.join(', ')}
          </p>
          {missing.length > 0 && (
            <>
              <p className="small" style={{ margin: 0 }}>
                <span className="muted">Fehlt: </span>
                {missing.join(', ')}
              </p>
              <button className="link small" onClick={() => buyMissing(r, missingLines)}>
                <Icon e="🛒" /> Fehlendes auf die Einkaufsliste
              </button>
            </>
          )}
          {info[r.id] && <p className="small" style={{ margin: 0 }}>{info[r.id]}</p>}
        </section>
      ))}
    </div>
  )
}
