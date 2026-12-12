import Icon from '../components/Icon'
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { SaveStatus, useAutoSave } from '../components/autosave'
import { auth, db } from '../firebase'
import { useMembers } from '../members'
import { parseIcs, type IcsEvent } from './ics'
import { addDays, today } from './schedule'

type Reminder = {
  id: string
  title: string
  body: string
  date: string
  time: string
  fireAt: number
  done: boolean
  source: 'manual' | 'ics'
}

const pad = (n: number) => String(n).padStart(2, '0')
const fireAtOf = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime()
const dayLabel = (date: string, now: string) => {
  if (date === now) return 'Heute'
  if (date === addDays(now, 1)) return 'Morgen'
  return new Date(`${date}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
}
function nextFullHour() {
  const d = new Date()
  d.setHours(d.getHours() + 1, 0, 0, 0)
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:00` }
}
/** Kurzer, stabiler Schlüssel – damit ein erneuter Import keine doppelten Erinnerungen anlegt */
function hash(s: string) {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** Fällige Erinnerungen sofort verschicken lassen (falls der Zeitplan-Dienst mal hängt) */
async function triggerDue(hid: string) {
  const token = await auth.currentUser?.getIdToken()
  if (!token) return
  await fetch('/api/reminders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ householdId: hid }),
  })
}

type View = { type: 'list' } | { type: 'form'; reminder?: Reminder } | { type: 'import'; events: IcsEvent[]; fileName: string }

export default function Reminders() {
  const { hid, me, members } = useMembers()
  const [items, setItems] = useState<Reminder[]>([])
  const [view, setView] = useState<View>({ type: 'list' })
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const now = today()
  const col = collection(db, 'households', hid, 'reminders')

  useEffect(
    () =>
      onSnapshot(query(collection(db, 'households', hid, 'reminders'), where('done', '==', false)), (snap) =>
        setItems(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as Reminder)
            .sort((a, b) => a.fireAt - b.fireAt),
        ),
      ),
    [hid],
  )
  useEffect(() => {
    triggerDue(hid).catch(() => {})
  }, [hid])

  const groups = useMemo(() => {
    const g: { date: string; items: Reminder[] }[] = []
    for (const r of items) {
      let x = g.find((y) => y.date === r.date)
      if (!x) g.push((x = { date: r.date, items: [] }))
      x.items.push(r)
    }
    return g
  }, [items])

  async function save(title: string, date: string, time: string, id?: string) {
    const data = { title, date, time, fireAt: fireAtOf(date, time), pending: members, done: false }
    if (id) await updateDoc(doc(col, id), data)
    else await addDoc(col, { ...data, body: '', source: 'manual', createdBy: me, createdAt: serverTimestamp() })
    setView({ type: 'list' })
  }

  async function onFile(file: File) {
    setError('')
    try {
      const events = parseIcs(await file.text())
      if (!events.length) {
        setError('In dieser Datei wurden keine kommenden Termine gefunden.')
        return
      }
      setView({ type: 'import', events, fileName: file.name })
    } catch {
      setError('Die Datei konnte nicht gelesen werden. Ist es eine Kalenderdatei (.ics)?')
    }
  }

  if (view.type === 'form') {
    return (
      <ReminderForm
        initial={view.reminder}
        onCancel={() => setView({ type: 'list' })}
        onSave={save}
        onAutoSave={(title, date, time, id) => updateDoc(doc(col, id), { title, date, time, fireAt: fireAtOf(date, time), pending: members, done: false })}
      />
    )
  }
  if (view.type === 'import') {
    return (
      <IcsImport
        events={view.events}
        fileName={view.fileName}
        onCancel={() => setView({ type: 'list' })}
        onImport={async (list) => {
          for (let i = 0; i < list.length; i += 400) {
            const batch = writeBatch(db)
            for (const r of list.slice(i, i + 400)) {
              batch.set(doc(col, `ics_${hash(`${r.uid}|${r.eventDate}|${r.title}`)}`), {
                title: r.title,
                body: r.body,
                date: r.date,
                time: r.time,
                fireAt: fireAtOf(r.date, r.time),
                pending: members,
                done: false,
                source: 'ics',
                createdBy: me,
                createdAt: serverTimestamp(),
              })
            }
            await batch.commit()
          }
          setView({ type: 'list' })
        }}
      />
    )
  }

  return (
    <div className="stack">
      <div className="task-toolbar">
        <button onClick={() => fileRef.current?.click()}><Icon e="📅" /> Kalender importieren</button>
        <button className="primary" onClick={() => setView({ type: 'form' })}>
          + Erinnerung
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".ics,text/calendar"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onFile(f)
        }}
      />
      {error && <p className="error">{error}</p>}
      {items.length === 0 && (
        <p className="muted placeholder">
          Noch keine Erinnerungen. Eine Erinnerung benachrichtigt alle im Haushalt zur eingestellten Uhrzeit. Den
          Abfuhrkalender deiner Stadt kannst du als .ics-Datei importieren.
        </p>
      )}
      {groups.map((g) => (
        <section key={g.date}>
          <h3 className="group-title">{dayLabel(g.date, now)}</h3>
          <ul className="list card">
            {g.items.map((r) => (
              <li key={r.id} className="item task-item">
                <span className="reminder-time">{r.time}</span>
                <div className="task-main" onClick={() => setView({ type: 'form', reminder: r })}>
                  <span className="task-title">{r.title}</span>
                  {r.body && <span className="small muted">{r.body}</span>}
                </div>
                <button className="icon-btn" aria-label="Löschen" onClick={() => deleteDoc(doc(col, r.id))}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {items.length > 0 && (
        <p className="muted small">Während deiner Nachtruhe kommt die Benachrichtigung erst danach.</p>
      )}
    </div>
  )
}

function ReminderForm({
  initial,
  onSave,
  onAutoSave,
  onCancel,
}: {
  initial?: Reminder
  onSave: (title: string, date: string, time: string, id?: string) => Promise<void>
  onAutoSave: (title: string, date: string, time: string, id: string) => Promise<void>
  onCancel: () => void
}) {
  const def = nextFullHour()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [date, setDate] = useState(initial?.date ?? def.date)
  const [time, setTime] = useState(initial?.time ?? def.time)
  const [busy, setBusy] = useState(false)
  const past = fireAtOf(date, time) < Date.now()
  // Beim Bearbeiten direkt speichern
  const { state: saveState } = useAutoSave(
    initial && title.trim() && date && time ? { title: title.trim(), date, time } : null,
    initial ? (v) => onAutoSave(v.title, v.date, v.time, initial.id) : undefined,
  )

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (initial) {
      ;(document.activeElement as HTMLElement | null)?.blur()
      return
    }
    if (!title.trim() || busy) return
    setBusy(true)
    try {
      await onSave(title.trim(), date, time)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack task-form" onSubmit={submit}>
      <h2>{initial ? 'Erinnerung bearbeiten' : 'Neue Erinnerung'}</h2>
      <input autoFocus={!initial} placeholder="Woran erinnern? (z. B. Gelber Sack raus)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="row2">
        <label className="field">
          Datum
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          Uhrzeit
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>
      {past && <p className="small owe">Dieser Zeitpunkt liegt in der Vergangenheit, die Erinnerung kommt dann sofort.</p>}
      <p className="muted small">Alle im Haushalt bekommen zu dieser Zeit eine Benachrichtigung.</p>
      {initial ? (
        <>
          <SaveStatus state={saveState} invalid={title.trim() ? undefined : 'Ohne Titel wird nicht gespeichert'} />
          <button type="button" className="primary" onClick={onCancel}>
            Fertig
          </button>
        </>
      ) : (
        <div className="form-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button className="primary" disabled={!title.trim() || busy}>
            Anlegen
          </button>
        </div>
      )}
    </form>
  )
}

type ImportItem = { uid: string; title: string; body: string; eventDate: string; date: string; time: string }

function IcsImport({
  events,
  fileName,
  onImport,
  onCancel,
}: {
  events: IcsEvent[]
  fileName: string
  onImport: (list: ImportItem[]) => Promise<void>
  onCancel: () => void
}) {
  // Nach Titel gruppieren (z. B. Restmüll, Biotonne, Papier)
  const titles = useMemo(() => {
    const m = new Map<string, { count: number; next: string }>()
    for (const e of events) {
      const x = m.get(e.title)
      if (x) x.count++
      else m.set(e.title, { count: 1, next: e.date })
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [events])
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(titles.map(([t]) => t)))
  const [dayBefore, setDayBefore] = useState(true)
  const [time, setTime] = useState('19:00')
  const [busy, setBusy] = useState(false)
  const hasAllDay = events.some((e) => !e.time)

  const list: ImportItem[] = events
    .filter((e) => chosen.has(e.title))
    .map((e) => {
      if (e.time) return { uid: e.uid, title: e.title, body: 'Termin jetzt', eventDate: e.date, date: e.date, time: e.time }
      const date = dayBefore ? addDays(e.date, -1) : e.date
      return { uid: e.uid, title: e.title, body: dayBefore ? 'Morgen' : 'Heute', eventDate: e.date, date, time }
    })
    .filter((r) => fireAtOf(r.date, r.time) > Date.now())

  return (
    <div className="card stack task-form">
      <h2>Kalender importieren</h2>
      <p className="muted small">
        {fileName}: {events.length} kommende Termine. Wähle aus, woran ihr erinnert werden wollt.
      </p>
      <div className="stack ics-titles">
        {titles.map(([t, info]) => (
          <label key={t} className="toggle-row">
            <input
              type="checkbox"
              checked={chosen.has(t)}
              onChange={(e) => {
                const next = new Set(chosen)
                if (e.target.checked) next.add(t)
                else next.delete(t)
                setChosen(next)
              }}
            />
            <span>
              {t}
              <span className="muted small">
                {' '}
                · {info.count}× · ab {new Date(`${info.next}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}
              </span>
            </span>
          </label>
        ))}
      </div>
      {hasAllDay && (
        <>
          <span className="field-label">Wann erinnern?</span>
          <div className="segmented">
            <button type="button" className={dayBefore ? 'active' : ''} onClick={() => setDayBefore(true)}>
              Am Vortag
            </button>
            <button type="button" className={!dayBefore ? 'active' : ''} onClick={() => setDayBefore(false)}>
              Am selben Tag
            </button>
          </div>
          <label className="field">
            Uhrzeit
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </>
      )}
      <div className="form-actions">
        <button type="button" onClick={onCancel}>
          Abbrechen
        </button>
        <button
          className="primary"
          disabled={!list.length || busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onImport(list)
            } finally {
              setBusy(false)
            }
          }}
        >
          {list.length} Erinnerungen anlegen
        </button>
      </div>
    </div>
  )
}
