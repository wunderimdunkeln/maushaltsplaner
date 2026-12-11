import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { db } from '../firebase'
import { noteAdded, noteChecked, noteRemoved } from '../notifications'
import { useSession } from '../session'
import { CATEGORIES, categoryOf, guessCategory, normalize, type CategoryId } from './categories'

type Item = {
  id: string
  name: string
  category: CategoryId
  checked: boolean
  createdBy?: string
}
type HistoryEntry = { id: string; name: string; category: CategoryId; count: number }

export default function ShoppingList() {
  const { household, user, profile } = useSession()
  const hid = household!.id
  const [items, setItems] = useState<Item[]>([])
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [hint, setHint] = useState('')

  const itemsCol = collection(db, 'households', hid, 'shoppingItems')
  const historyCol = collection(db, 'households', hid, 'itemHistory')

  useEffect(
    () =>
      onSnapshot(query(collection(db, 'households', hid, 'shoppingItems'), orderBy('createdAt')), (snap) =>
        setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Item)),
      ),
    [hid],
  )
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'households', hid, 'itemHistory'), orderBy('count', 'desc'), limit(200)),
        (snap) => setHistory(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as HistoryEntry)),
      ),
    [hid],
  )

  const open = items.filter((i) => !i.checked)
  const done = items.filter((i) => i.checked)
  const groups = useMemo(
    () =>
      CATEGORIES.map((c) => ({ ...c, items: open.filter((i) => categoryOf(i.category).id === c.id) })).filter(
        (g) => g.items.length > 0,
      ),
    [open],
  )
  const suggestions = useMemo(() => {
    const q = normalize(text)
    if (!q) return []
    const onList = new Set(open.map((i) => normalize(i.name)))
    return history.filter((h) => h.id.includes(q) && !onList.has(h.id)).slice(0, 5)
  }, [text, history, open])

  async function add(rawName: string, knownCategory?: CategoryId) {
    const name = rawName.trim()
    if (!name) return
    const key = normalize(name)
    setText('')
    const existing = items.find((i) => normalize(i.name) === key)
    if (existing && !existing.checked) {
      setHint(`„${existing.name}“ steht schon auf der Liste.`)
      return
    }
    setHint('')
    const category = knownCategory ?? history.find((h) => h.id === key)?.category ?? guessCategory(name)
    noteAdded(hid, name)
    if (existing) {
      await updateDoc(doc(itemsCol, existing.id), { checked: false, createdAt: serverTimestamp() })
    } else {
      await setDoc(doc(itemsCol), {
        name,
        category,
        checked: false,
        createdAt: serverTimestamp(),
        createdBy: profile?.displayName ?? user?.email ?? '',
      })
    }
    await setDoc(doc(historyCol, key.replaceAll('/', '∕')), { name, category, count: increment(1) }, { merge: true })
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    add(text)
  }

  function toggle(item: Item) {
    noteChecked(hid, item.name, !item.checked)
    return updateDoc(doc(itemsCol, item.id), { checked: !item.checked })
  }

  function remove(item: Item) {
    if (!item.checked) noteRemoved(hid, item.name)
    setEditing(null)
    return deleteDoc(doc(itemsCol, item.id))
  }

  async function changeCategory(item: Item, category: CategoryId) {
    setEditing(null)
    await updateDoc(doc(itemsCol, item.id), { category })
    // Merken, damit der Artikel beim nächsten Mal gleich richtig einsortiert wird
    await setDoc(doc(historyCol, normalize(item.name).replaceAll('/', '∕')), { name: item.name, category }, { merge: true })
  }

  async function clearDone() {
    const batch = writeBatch(db)
    done.forEach((i) => batch.delete(doc(itemsCol, i.id)))
    await batch.commit()
  }

  function renderRow(item: Item) {
    return (
      <li key={item.id} className={`item ${item.checked ? 'checked' : ''}`}>
        <button className="check" aria-label={item.checked ? 'Wieder offen' : 'Abhaken'} onClick={() => toggle(item)}>
          {item.checked ? '✓' : ''}
        </button>
        <span className="name" onClick={() => toggle(item)}>
          {item.name}
        </span>
        {!item.checked && (
          <button className="icon-btn" aria-label="Kategorie ändern" onClick={() => setEditing(editing === item.id ? null : item.id)}>
            ⋯
          </button>
        )}
        {item.checked && (
          <button className="icon-btn" aria-label="Löschen" onClick={() => remove(item)}>
            ✕
          </button>
        )}
        {editing === item.id && (
          <div className="chips">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                className={c.id === item.category ? 'chip active' : 'chip'}
                onClick={() => changeCategory(item, c.id)}
              >
                {c.icon} {c.label}
              </button>
            ))}
            <button className="chip danger" onClick={() => remove(item)}>
              🗑️ Entfernen
            </button>
          </div>
        )}
      </li>
    )
  }

  return (
    <div className="stack">
      <form className="add-row" onSubmit={submit}>
        <input
          placeholder="Was wird gebraucht?"
          value={text}
          onChange={(e) => setText(e.target.value)}
          enterKeyHint="done"
          autoComplete="off"
        />
        <button className="primary" disabled={!text.trim()} aria-label="Hinzufügen">
          +
        </button>
      </form>
      {suggestions.length > 0 && (
        <div className="chips">
          {suggestions.map((s) => (
            <button key={s.id} className="chip" onClick={() => add(s.name, s.category)}>
              {categoryOf(s.category).icon} {s.name}
            </button>
          ))}
        </div>
      )}
      {hint && <p className="muted small">{hint}</p>}

      {open.length === 0 && <p className="muted placeholder">Die Liste ist leer. 🎉</p>}

      {groups.map((g) => (
        <section key={g.id}>
          <h3 className="group-title">
            {g.icon} {g.label}
          </h3>
          <ul className="list card">
            {g.items.map(renderRow)}
          </ul>
        </section>
      ))}

      {done.length > 0 && (
        <section>
          <div className="group-head">
            <h3 className="group-title">Im Wagen ({done.length})</h3>
            <button className="link small" onClick={clearDone}>
              Alle entfernen
            </button>
          </div>
          <ul className="list card">
            {done.map(renderRow)}
          </ul>
        </section>
      )}
    </div>
  )
}
