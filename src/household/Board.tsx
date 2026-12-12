import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, updateDoc, type Timestamp } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../firebase'
import { useMembers } from '../members'
import { noteBoard } from '../notifications'
import './household.css'

export type BoardNote = { id: string; text: string; by: string; createdAt?: Timestamp | null; pinned?: boolean }

const when = (n: BoardNote) => n.createdAt?.toMillis?.() ?? Date.now()
function ago(ms: number) {
  const min = Math.round((Date.now() - ms) / 60_000)
  if (min < 1) return 'gerade eben'
  if (min < 60) return `vor ${min} Min.`
  const h = Math.round(min / 60)
  if (h < 24) return `vor ${h} Std.`
  const d = Math.round(h / 24)
  return d === 1 ? 'gestern' : `vor ${d} Tagen`
}

/** Pinnwand: kurze Notizen füreinander, z. B. „Paket kommt Dienstag“ */
export default function Board() {
  const { hid, me, nameOf } = useMembers()
  const [notes, setNotes] = useState<BoardNote[]>([])
  const [loaded, setLoaded] = useState(false)
  const [text, setText] = useState('')
  const [undo, setUndo] = useState<BoardNote | null>(null)
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const col = collection(db, 'households', hid, 'notes')

  useEffect(
    () =>
      onSnapshot(collection(db, 'households', hid, 'notes'), (snap) => {
        setNotes(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as BoardNote))
        setLoaded(true)
      }),
    [hid],
  )
  useEffect(() => () => clearTimeout(undoTimer.current), [])

  // Angeheftete zuerst, sonst neueste oben (sortiert im Browser, siehe Leistungsregel)
  const sorted = useMemo(() => [...notes].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || when(b) - when(a)), [notes])

  async function add(e: { preventDefault: () => void }) {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    setText('')
    await addDoc(col, { text: t, by: me, createdAt: serverTimestamp() })
    noteBoard(hid, t)
  }

  function remove(n: BoardNote) {
    clearTimeout(undoTimer.current)
    setUndo(n)
    undoTimer.current = setTimeout(() => setUndo(null), 6000)
    return deleteDoc(doc(col, n.id))
  }

  async function restore() {
    if (!undo) return
    clearTimeout(undoTimer.current)
    const { id, ...data } = undo
    setUndo(null)
    await setDoc(doc(col, id), { ...data, createdAt: data.createdAt ?? serverTimestamp() })
  }

  return (
    <div className="stack">
      <form className="board-add" onSubmit={add}>
        <textarea
          rows={2}
          placeholder="Notiz für euch, z. B. „Paket kommt Dienstag“"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) add(e)
          }}
        />
        <button className="primary" disabled={!text.trim()}>
          📌 Anheften
        </button>
      </form>
      {loaded && sorted.length === 0 && <p className="muted placeholder">Noch nichts angeheftet.</p>}
      <ul className="board">
        {sorted.map((n) => (
          <li key={n.id} className={n.pinned ? 'board-note pinned' : 'board-note'}>
            <p>{n.text}</p>
            <div className="board-meta">
              <span className="muted small">
                {n.by === me ? 'Ich' : nameOf(n.by)} · {ago(when(n))}
              </span>
              <button
                className="icon-btn"
                aria-label={n.pinned ? 'Nicht mehr oben halten' : 'Oben halten'}
                title={n.pinned ? 'Nicht mehr oben halten' : 'Oben halten'}
                onClick={() => updateDoc(doc(col, n.id), { pinned: !n.pinned })}
              >
                {n.pinned ? '📍' : '📌'}
              </button>
              <button className="icon-btn" aria-label="Erledigt, entfernen" title="Erledigt, entfernen" onClick={() => remove(n)}>
                ✓
              </button>
            </div>
          </li>
        ))}
      </ul>
      {undo && (
        <div className="toast">
          <span>Notiz entfernt</span>
          <button className="link" onClick={restore}>
            Rückgängig
          </button>
        </div>
      )}
    </div>
  )
}
