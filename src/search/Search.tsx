import { collection, getDocs, getDocsFromCache, type QuerySnapshot } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { db } from '../firebase'
import { navigateTo } from '../deepLink'
import { kindOf } from '../household/Knowledge'
import Icon from '../components/Icon'
import '../household/household.css'

type Hit = { key: string; title: string; sub: string; icon: string; text: string; go: () => void }
type Group = { id: string; groupIcon: string; label: string; hits: Hit[] }

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')

const euro = (cents: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format((Number(cents) || 0) / 100)
const date = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** Erst frisch vom Server, offline aus dem Zwischenspeicher */
async function load(hid: string, name: string): Promise<QuerySnapshot> {
  const ref = collection(db, 'households', hid, name)
  try {
    return await getDocs(ref)
  } catch {
    return getDocsFromCache(ref)
  }
}

async function loadAll(hid: string): Promise<Group[]> {
  const [recipes, tasks, reminders, expenses, items, notes, infos] = await Promise.all(
    ['recipes', 'tasks', 'reminders', 'expenses', 'shoppingItems', 'notes', 'infos'].map((n) => load(hid, n).catch(() => null)),
  )
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const groups: Group[] = [
    {
      id: 'recipes',
      groupIcon: '🍲',
      label: 'Rezepte',
      hits: (recipes?.docs ?? []).map((d) => {
        const r = d.data()
        return {
          key: d.id,
          icon: r.favorite ? '❤️' : '🍲',
          title: s(r.title),
          sub: arr(r.categories).join(', '),
          text: [s(r.title), arr(r.categories).join(' '), arr(r.ingredients).join(' '), s(r.notes), s(r.description)].join(' '),
          go: () => navigateTo('rezepte', d.id),
        }
      }),
    },
    {
      id: 'tasks',
      groupIcon: '✅',
      label: 'Aufgaben',
      hits: (tasks?.docs ?? []).map((d) => {
        const t = d.data()
        return {
          key: d.id,
          icon: t.done ? '☑️' : '✅',
          title: s(t.title),
          sub: [t.done ? 'erledigt' : t.due ? `fällig ${date(s(t.due))}` : '', s(t.note)].filter(Boolean).join(' · '),
          text: [s(t.title), s(t.note)].join(' '),
          go: () => navigateTo('aufgaben', d.id),
        }
      }),
    },
    {
      id: 'reminders',
      groupIcon: '⏰',
      label: 'Erinnerungen',
      hits: (reminders?.docs ?? [])
        .filter((d) => !d.get('skipped'))
        .map((d) => {
          const r = d.data()
          return {
            key: d.id,
            icon: '⏰',
            title: s(r.title),
            sub: [date(s(r.date)), s(r.time), s(r.body)].filter(Boolean).join(' · '),
            text: [s(r.title), s(r.body)].join(' '),
            go: () => navigateTo('aufgaben', 'erinnerungen'),
          }
        }),
    },
    {
      id: 'shopping',
      groupIcon: '🛒',
      label: 'Einkauf',
      hits: (items?.docs ?? []).map((d) => {
        const i = d.data()
        return {
          key: d.id,
          icon: i.checked ? '☑️' : '🛒',
          title: [s(i.qty), s(i.name)].filter(Boolean).join(' '),
          sub: i.checked ? 'im Wagen' : 'auf der Liste',
          text: s(i.name),
          go: () => navigateTo('einkauf', s(i.list) || 'main'),
        }
      }),
    },
    {
      id: 'expenses',
      groupIcon: '💶',
      label: 'Ausgaben',
      hits: (expenses?.docs ?? [])
        .sort((a, b) => s(b.get('date')).localeCompare(s(a.get('date'))))
        .map((d) => {
          const e = d.data()
          const settle = e.kind === 'settlement'
          return {
            key: d.id,
            icon: settle ? '🤝' : '💶',
            title: settle ? `Ausgleich ${euro(e.amount)}` : `${s(e.title)} · ${euro(e.amount)}`,
            sub: date(s(e.date)),
            text: [settle ? 'Ausgleich' : s(e.title), s(e.category), String((Number(e.amount) || 0) / 100).replace('.', ',')].join(' '),
            go: () => navigateTo('kosten'),
          }
        }),
    },
    {
      id: 'notes',
      groupIcon: '📌',
      label: 'Pinnwand',
      hits: (notes?.docs ?? []).map((d) => ({
        key: d.id,
        icon: '📌',
        title: s(d.get('text')),
        sub: '',
        text: s(d.get('text')),
        go: () => navigateTo('haushalt', 'pinnwand'),
      })),
    },
    {
      id: 'infos',
      groupIcon: '📒',
      label: 'Haushaltswissen',
      hits: (infos?.docs ?? []).map((d) => {
        const i = d.data()
        return {
          key: d.id,
          icon: kindOf(s(i.kind)).icon,
          title: s(i.title),
          sub: s(i.text),
          text: [s(i.title), s(i.text), kindOf(s(i.kind)).label].join(' '),
          go: () => navigateTo('haushalt', `wissen/${d.id}`),
        }
      }),
    },
  ]
  for (const g of groups) for (const h of g.hits) h.text = norm(`${h.title} ${h.text}`)
  return groups
}

/** Suchwort im Titel hervorheben */
function highlight(text: string, words: string[]): ReactNode {
  const w = words.find((x) => norm(text).includes(x))
  if (!w) return text
  const i = norm(text).indexOf(w)
  // norm() kann die Länge verändern (ß → ss); dann ohne Hervorhebung
  if (norm(text).length !== text.length) return text
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + w.length)}</mark>
      {text.slice(i + w.length)}
    </>
  )
}

const PER_GROUP = 8

export default function Search({ hid, onClose }: { hid: string; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [error, setError] = useState('')
  const [more, setMore] = useState<Set<string>>(new Set())
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    loadAll(hid).then(setGroups, () => setError('Die Daten konnten nicht geladen werden.'))
  }, [hid])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const words = useMemo(() => norm(q).split(/\s+/).filter(Boolean), [q])
  const results = useMemo(() => {
    if (!groups || words.length === 0) return []
    return groups
      .map((g) => ({
        ...g,
        hits: g.hits
          .filter((h) => words.every((w) => h.text.includes(w)))
          // Treffer im Titel zuerst
          .sort((a, b) => Number(words.every((w) => norm(b.title).includes(w))) - Number(words.every((w) => norm(a.title).includes(w)))),
      }))
      .filter((g) => g.hits.length > 0)
  }, [groups, words])

  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet search-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Suche">
        <div className="add-row inline">
          <input
            ref={input}
            type="search"
            placeholder="Alles durchsuchen …"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
            enterKeyHint="search"
          />
          <button className="link" onClick={onClose} style={{ fontSize: '1rem', padding: '0 0.25rem' }}>
            Fertig
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {!groups && !error && <p className="muted small">Lädt …</p>}
        {groups && words.length === 0 && (
          <p className="muted small">Sucht in Rezepten (auch Zutaten), Aufgaben, Erinnerungen, Einkauf, Ausgaben, Pinnwand und Haushaltswissen.</p>
        )}
        {groups && words.length > 0 && results.length === 0 && <p className="muted small">Nichts gefunden.</p>}
        {results.map((g) => {
          const all = more.has(g.id)
          return (
            <section key={g.id}>
              <h3 className="group-title search-group">
                <Icon e={g.groupIcon} /> {g.label} ({g.hits.length})
              </h3>
              <div className="card" style={{ padding: 0 }}>
                {(all ? g.hits : g.hits.slice(0, PER_GROUP)).map((h) => (
                  <button
                    key={h.key}
                    className="search-hit"
                    onClick={() => {
                      onClose()
                      h.go()
                    }}
                  >
                    <span><Icon e={h.icon} /></span>
                    <span style={{ minWidth: 0 }}>
                      <span className="t">{highlight(h.title, words)}</span>
                      {h.sub && <span className="s">{h.sub}</span>}
                    </span>
                  </button>
                ))}
              </div>
              {!all && g.hits.length > PER_GROUP && (
                <button className="link small" onClick={() => setMore(new Set(more).add(g.id))}>
                  Alle {g.hits.length} zeigen
                </button>
              )}
            </section>
          )
        })}
      </div>
    </div>,
    document.body,
  )
}
