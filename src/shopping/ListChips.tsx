import { doc, updateDoc, writeBatch } from 'firebase/firestore'
import Icon from '../components/Icon'
import { useState } from 'react'
import { db } from '../firebase'
import type { ShoppingListInfo } from '../session'

export const MAIN_LIST: ShoppingListInfo = { id: 'main', name: 'Supermarkt', icon: '🛒' }

const ICONS: [RegExp, string][] = [
  [/drogerie|dm\b|rossmann|müller|bad|hygiene/i, '🧴'],
  [/bau|werkzeug|hornbach|obi|toom|garten/i, '🔨'],
  [/apotheke|medi/i, '💊'],
  [/getränk|wein|bier/i, '🥤'],
  [/geschenk|geburtstag|weihnacht/i, '🎁'],
  [/tier|hund|katze/i, '🐾'],
  [/kleid|mode|schuh/i, '👕'],
  [/ikea|möbel|wohnen|deko/i, '🛋️'],
  [/markt|bäcker|metzger|bio/i, '🧺'],
]
const iconFor = (name: string) => ICONS.find(([re]) => re.test(name))?.[1] ?? '📝'

type Props = {
  hid: string
  lists: ShoppingListInfo[]
  activeId: string
  counts: Record<string, number>
  items: { id: string; list?: string }[]
  onChoose: (id: string) => void
}

/** Auswahl der Einkaufsliste (Supermarkt, Drogerie, Baumarkt …) */
export default function ListChips({ hid, lists, activeId, counts, items, onChoose }: Props) {
  const [menu, setMenu] = useState(false)
  const extra = lists.filter((l) => l.id !== MAIN_LIST.id)
  const active = lists.find((l) => l.id === activeId)
  const save = (next: ShoppingListInfo[]) => updateDoc(doc(db, 'households', hid), { shoppingLists: next })

  async function add() {
    const name = prompt('Name der neuen Liste (z. B. „Drogerie“ oder „Baumarkt“):')?.trim()
    if (!name) return
    const id = crypto.randomUUID().slice(0, 8)
    await save([...extra, { id, name, icon: iconFor(name) }])
    onChoose(id)
  }

  async function rename() {
    setMenu(false)
    if (!active) return
    const name = prompt('Neuer Name:', active.name)?.trim()
    if (!name || name === active.name) return
    await save(extra.map((l) => (l.id === active.id ? { ...l, name, icon: iconFor(name) } : l)))
  }

  async function remove() {
    setMenu(false)
    if (!active) return
    const onList = items.filter((i) => i.list === active.id)
    const msg = onList.length
      ? `Liste „${active.name}“ mit ${onList.length === 1 ? '1 Artikel' : `${onList.length} Artikeln`} löschen?`
      : `Liste „${active.name}“ löschen?`
    if (!confirm(msg)) return
    const batch = writeBatch(db)
    for (const i of onList) batch.delete(doc(db, 'households', hid, 'shoppingItems', i.id))
    batch.update(doc(db, 'households', hid), { shoppingLists: extra.filter((l) => l.id !== active.id) })
    await batch.commit()
    onChoose(MAIN_LIST.id)
  }

  async function move(dir: -1 | 1) {
    const i = extra.findIndex((l) => l.id === activeId)
    const j = i + dir
    if (i < 0 || j < 0 || j >= extra.length) return
    const next = [...extra]
    ;[next[i], next[j]] = [next[j], next[i]]
    await save(next)
  }

  return (
    <div className="stack" style={{ gap: '0.5rem' }}>
      <div className="chips scroll" role="tablist" aria-label="Einkaufslisten">
        {lists.map((l) => (
          <button
            key={l.id}
            role="tab"
            aria-selected={l.id === activeId}
            className={l.id === activeId ? 'chip shop active' : 'chip shop'}
            onClick={() => {
              if (l.id === activeId) setMenu(l.id !== MAIN_LIST.id && !menu)
              else {
                setMenu(false)
                onChoose(l.id)
              }
            }}
          >
            <Icon e={l.icon} /> {l.name}
            {(counts[l.id] ?? 0) > 0 && <span className="muted"> {counts[l.id]}</span>}
            {l.id === activeId && l.id !== MAIN_LIST.id && <span aria-hidden> ⌄</span>}
          </button>
        ))}
        <button className="chip shop add" onClick={add}>
          + Liste
        </button>
      </div>
      {menu && active && active.id !== MAIN_LIST.id && (
        <div className="chips">
          {extra.length > 1 && (
            <>
              <button className="chip" onClick={() => move(-1)} disabled={extra[0].id === active.id}>
                ◀ Nach vorne
              </button>
              <button className="chip" onClick={() => move(1)} disabled={extra[extra.length - 1].id === active.id}>
                Nach hinten ▶
              </button>
            </>
          )}
          <button className="chip" onClick={rename}>
            <Icon e="✏️" /> Umbenennen
          </button>
          <button className="chip danger" onClick={remove}>
            <Icon e="🗑️" /> Liste löschen
          </button>
        </div>
      )}
    </div>
  )
}
