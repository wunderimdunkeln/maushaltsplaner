import Icon from '../components/Icon'
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { SaveStatus, useAutoSave } from '../components/autosave'
import { auth, db } from '../firebase'
import { useMembers } from '../members'
import { useSession } from '../session'
import { gapToRepeat, patternKey, typicalGap } from '../../api/_lib/patterns'
import { detectRepeat, nextOccurrence, reminderRepeatLabel, type ReminderRepeat, type ReminderUnit } from '../../api/_lib/reminderSeries'
import { parseIcs, type IcsEvent } from './ics'
import { addDays, today } from './schedule'
import { useBack } from '../backButton'

type Reminder = {
  id: string
  title: string
  body: string
  date: string
  time: string
  fireAt: number
  done: boolean
  source: 'manual' | 'ics'
  /** Wiederholung nach Regel */
  repeat?: ReminderRepeat | null
  /** Weitere Termine (z. B. aus einem Kalender-Import) */
  dates?: string[] | null
  tz?: string | null
  /** Dateiname des Kalender-Imports */
  importName?: string | null
  anchorDay?: number | null
}

const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin'
const isSeries = (r: Reminder) => !!r.repeat || !!r.dates?.length
const shortDate = (d: string, year = false) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) })
/** „🔁 alle 2 Wochen“ oder „📅 noch 12 Termine bis 18. Dez. 2027“ */
function seriesLabel(r: Reminder) {
  if (r.repeat) return `🔁 ${reminderRepeatLabel(r.repeat)}`
  const dates = r.dates ?? []
  if (!dates.length) return ''
  const last = dates[dates.length - 1]
  const rule = detectRepeat([r.date, ...dates])
  return `${rule ? `🔁 ${reminderRepeatLabel(rule)}` : `📅 noch ${dates.length} weitere Termine`} · bis ${shortDate(last, true)}`
}
type Suggestion =
  | { kind: 'merge'; key: string; title: string; time: string; items: Reminder[]; rule: ReminderRepeat | null }
  | { kind: 'repeat'; key: string; title: string; time: string; every: number; last: string; target?: Reminder }
const RCHIPS: { id: string; repeat: ReminderRepeat | null }[] = [
  { id: 'once', repeat: null },
  { id: 'd1', repeat: { every: 1, unit: 'day' } },
  { id: 'w1', repeat: { every: 1, unit: 'week' } },
  { id: 'w2', repeat: { every: 2, unit: 'week' } },
  { id: 'm1', repeat: { every: 1, unit: 'month' } },
  { id: 'y1', repeat: { every: 1, unit: 'year' } },
]
const sameR = (a?: ReminderRepeat | null, b?: ReminderRepeat | null) => (!a && !b) || (!!a && !!b && a.every === b.every && a.unit === b.unit)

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
  const [all, setAll] = useState<Reminder[]>([])
  const [since] = useState(() => Date.now() - 400 * 86_400_000)
  const [confirm, setConfirm] = useState<string | null>(null)
  const { household } = useSession()
  const dismissed = (household as { reminderPatterns?: Record<string, { never?: boolean }> } | null)?.reminderPatterns ?? {}
  const [view, setView] = useState<View>({ type: 'list' })
  useBack(view.type !== 'list', () => setView({ type: 'list' }))
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const now = today()
  const col = collection(db, 'households', hid, 'reminders')

  useEffect(
    () =>
      // Offene und erledigte des letzten Jahres (für die Mustererkennung)
      onSnapshot(query(collection(db, 'households', hid, 'reminders'), where('fireAt', '>=', since)), (snap) =>
        setAll(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Reminder).sort((a, b) => a.fireAt - b.fireAt)),
      ),
    [hid, since],
  )
  const items = useMemo(() => all.filter((r) => !r.done), [all])

  // Mustererkennung: viele Einzel-Erinnerungen mit gleichem Titel und gleicher Uhrzeit → Serie;
  // eine Erinnerung, die immer wieder im ähnlichen Abstand angelegt wird → Wiederholung
  const suggestions = useMemo(() => {
    const out: Suggestion[] = []
    const byKey = new Map<string, Reminder[]>()
    for (const r of all) {
      const key = `${patternKey(r.title)}_${r.time.replace(':', '')}`
      byKey.set(key, [...(byKey.get(key) ?? []), r])
    }
    for (const [key, list] of byKey) {
      if (dismissed[key]?.never) continue
      const open = list.filter((r) => !r.done)
      if (open.some(isSeries)) continue
      const { title, time } = list[0]
      if (open.length >= 2) {
        const dates = open.map((r) => r.date)
        out.push({ kind: 'merge', key, title, time, items: open, rule: detectRepeat(dates) })
        continue
      }
      const dates = list.map((r) => r.date)
      const every = typicalGap(dates)
      if (!every) continue
      out.push({ kind: 'repeat', key, title, time, every, last: [...dates].sort().pop()!, target: open[0] })
    }
    return out
  }, [all, dismissed])

  // Kalender-Importe (zum gesamthaften Löschen)
  const imports = useMemo(() => {
    const m = new Map<string, Reminder[]>()
    for (const r of items) if (r.source === 'ics') m.set(r.importName || 'Kalender-Import', [...(m.get(r.importName || 'Kalender-Import') ?? []), r])
    return [...m.entries()]
  }, [items])

  async function deleteMany(list: Reminder[]) {
    for (let i = 0; i < list.length; i += 400) {
      const batch = writeBatch(db)
      for (const r of list.slice(i, i + 400)) batch.delete(doc(col, r.id))
      await batch.commit()
    }
  }

  async function merge(sg: Extract<Suggestion, { kind: 'merge' }>) {
    const [first, ...rest] = [...sg.items].sort((a, b) => a.fireAt - b.fireAt)
    await updateDoc(doc(col, first.id), { dates: rest.map((r) => r.date).sort(), tz: first.tz ?? localTz() })
    await deleteMany(rest)
  }

  async function makeRepeat(sg: Extract<Suggestion, { kind: 'repeat' }>) {
    const repeat = gapToRepeat(sg.every) as ReminderRepeat
    if (sg.target) {
      await updateDoc(doc(col, sg.target.id), { repeat, anchorDay: Number(sg.target.date.slice(8, 10)) })
      return
    }
    const next = nextOccurrence({ date: sg.last, time: sg.time, repeat, tz: localTz() }, Date.now())
    if (!next) return
    await addDoc(col, {
      title: sg.title,
      body: '',
      date: next.date,
      time: sg.time,
      fireAt: next.fireAt,
      repeat,
      anchorDay: Number(next.date.slice(8, 10)),
      tz: localTz(),
      pending: members,
      done: false,
      source: 'manual',
      createdBy: me,
      createdAt: serverTimestamp(),
    })
  }

  async function skipOne(r: Reminder) {
    const next = nextOccurrence(r, r.fireAt)
    if (next) await updateDoc(doc(col, r.id), { date: next.date, fireAt: next.fireAt, dates: next.dates, pending: members })
    else await deleteDoc(doc(col, r.id))
  }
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

  async function save(title: string, date: string, time: string, repeat: ReminderRepeat | null, id?: string) {
    const data = { title, date, time, fireAt: fireAtOf(date, time), pending: members, done: false, repeat, tz: localTz(), anchorDay: Number(date.slice(8, 10)) }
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
        onAutoSave={(title, date, time, repeat, id) =>
          updateDoc(doc(col, id), { title, date, time, fireAt: fireAtOf(date, time), pending: members, done: false, ...(repeat !== undefined ? { repeat, anchorDay: Number(date.slice(8, 10)) } : {}), tz: localTz() })
        }
        onSkip={view.reminder && isSeries(view.reminder) ? async () => { await skipOne(view.reminder!); setView({ type: 'list' }) } : undefined}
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
          // Pro Titel und Uhrzeit eine Serie statt vieler Einzel-Erinnerungen
          const series = new Map<string, ImportItem[]>()
          for (const r of list) series.set(`${r.title}|${r.time}`, [...(series.get(`${r.title}|${r.time}`) ?? []), r])
          const batch = writeBatch(db)
          for (const [key, group] of series) {
            const dates = [...new Set(group.map((r) => r.date))].sort()
            const first = group.find((r) => r.date === dates[0])!
            batch.set(doc(col, `ics_${hash(`${view.fileName}|${key}`)}`), {
              title: first.title,
              body: first.body,
              date: dates[0],
              time: first.time,
              fireAt: fireAtOf(dates[0], first.time),
              dates: dates.slice(1),
              tz: localTz(),
              importName: view.fileName,
              pending: members,
              done: false,
              source: 'ics',
              createdBy: me,
              createdAt: serverTimestamp(),
            })
          }
          await batch.commit()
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
      {suggestions.map((sg) => (
        <section key={sg.key} className="card stack suggestion">
          <p className="suggestion-text">
            💡 <strong>{sg.title}</strong> ({sg.time} Uhr){' '}
            {sg.kind === 'merge'
              ? `steht ${sg.items.length}× einzeln in der Liste${sg.rule ? `, ${reminderRepeatLabel(sg.rule)}` : ''}. Zu einer Serie zusammenfassen? Dann kannst du alle Termine gemeinsam bearbeiten oder löschen.`
              : `kommt etwa alle ${sg.every} Tage vor. Soll die Erinnerung sich ${reminderRepeatLabel(gapToRepeat(sg.every) as ReminderRepeat)} wiederholen?`}
          </p>
          <div className="chips">
            <button className="chip active" onClick={() => (sg.kind === 'merge' ? merge(sg) : makeRepeat(sg))}>
              {sg.kind === 'merge' ? '🔗 Zusammenfassen' : `🔁 Ja, ${reminderRepeatLabel(gapToRepeat(sg.every) as ReminderRepeat)}`}
            </button>
            <button className="chip" onClick={() => updateDoc(doc(db, 'households', hid), { [`reminderPatterns.${sg.key}`]: { never: true } })}>
              Nein danke
            </button>
          </div>
        </section>
      ))}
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
                  {isSeries(r) && <span className="small muted">{seriesLabel(r)}</span>}
                </div>
                <button
                  className="icon-btn"
                  aria-label="Löschen"
                  onClick={() => (isSeries(r) ? setConfirm(confirm === r.id ? null : r.id) : deleteDoc(doc(col, r.id)))}
                >
                  ✕
                </button>
                {confirm === r.id && (
                  <div className="chips task-actions">
                    <button className="chip" onClick={() => { setConfirm(null); skipOne(r) }}>
                      ⏭ Nur diesen Termin
                    </button>
                    <button className="chip danger" onClick={() => { setConfirm(null); deleteDoc(doc(col, r.id)) }}>
                      🗑 Ganze Serie löschen
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {imports.length > 0 && (
        <section>
          <h3 className="group-title">Importierte Kalender</h3>
          <ul className="list card">
            {imports.map(([name, list]) => {
              const count = list.reduce((n, r) => n + 1 + (r.dates?.length ?? 0), 0)
              const asking = confirm === `import:${name}`
              return (
                <li key={name} className="item task-item">
                  <div className="task-main">
                    <span className="task-title">📅 {name}</span>
                    <span className="small muted">
                      {list.length === 1 ? '1 Erinnerung' : `${list.length} Erinnerungen`} · {count} Termine
                    </span>
                  </div>
                  {asking ? (
                    <>
                      <button className="chip" onClick={() => setConfirm(null)}>
                        Doch nicht
                      </button>
                      <button className="chip danger" onClick={() => { setConfirm(null); deleteMany(list) }}>
                        Alle löschen
                      </button>
                    </>
                  ) : (
                    <button className="chip" onClick={() => setConfirm(`import:${name}`)}>
                      🗑 Alle löschen
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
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
  onSkip,
  onCancel,
}: {
  initial?: Reminder
  onSave: (title: string, date: string, time: string, repeat: ReminderRepeat | null, id?: string) => Promise<void>
  onAutoSave: (title: string, date: string, time: string, repeat: ReminderRepeat | null | undefined, id: string) => Promise<void>
  onSkip?: () => Promise<void>
  onCancel: () => void
}) {
  // Terminliste (Kalender-Import): Wiederholung ergibt sich aus der Liste, nicht änderbar
  const listSeries = !!initial?.dates?.length
  const [repeat, setRepeat] = useState<ReminderRepeat | null>(initial?.repeat ?? null)
  const [custom, setCustom] = useState(() => !!initial?.repeat && !RCHIPS.some((c) => sameR(c.repeat, initial.repeat)))
  const def = nextFullHour()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [date, setDate] = useState(initial?.date ?? def.date)
  const [time, setTime] = useState(initial?.time ?? def.time)
  const [busy, setBusy] = useState(false)
  const past = fireAtOf(date, time) < Date.now()
  // Beim Bearbeiten direkt speichern
  const { state: saveState } = useAutoSave(
    initial && title.trim() && date && time ? { title: title.trim(), date, time, repeat: listSeries ? undefined : repeat } : null,
    initial ? (v) => onAutoSave(v.title, v.date, v.time, v.repeat, initial.id) : undefined,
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
      await onSave(title.trim(), date, time, repeat)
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
      {listSeries ? (
        <p className="muted small">
          {seriesLabel(initial!)}. Titel und Uhrzeit gelten für alle Termine, das Datum nur für den nächsten.
        </p>
      ) : (
        <>
          <span className="field-label">Wiederholen?</span>
          <div className="chips">
            {RCHIPS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`chip ${!custom && sameR(repeat, c.repeat) ? 'active' : ''}`}
                onClick={() => {
                  setCustom(false)
                  setRepeat(c.repeat)
                }}
              >
                {c.repeat ? reminderRepeatLabel(c.repeat) : 'einmalig'}
              </button>
            ))}
            <button
              type="button"
              className={`chip ${custom ? 'active' : ''}`}
              onClick={() => {
                setCustom(true)
                setRepeat(repeat ?? { every: 3, unit: 'day' })
              }}
            >
              eigener Rhythmus …
            </button>
          </div>
          {custom && repeat && (
            <div className="every-row">
              <span>alle</span>
              <input
                inputMode="numeric"
                className="every-input"
                value={repeat.every}
                onChange={(e) => setRepeat({ ...repeat, every: Math.max(1, Math.min(365, parseInt(e.target.value.replace(/\D/g, ''), 10) || 1)) })}
              />
              <select value={repeat.unit} onChange={(e) => setRepeat({ ...repeat, unit: e.target.value as ReminderUnit })}>
                <option value="day">Tage</option>
                <option value="week">Wochen</option>
                <option value="month">Monate</option>
                <option value="year">Jahre</option>
              </select>
            </div>
          )}
        </>
      )}
      {onSkip && (
        <button type="button" className="link" onClick={onSkip}>
          ⏭ Nächsten Termin überspringen
        </button>
      )}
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
          {(() => {
            const n = new Set(list.map((r) => `${r.title}|${r.time}`)).size
            return n === 1 ? `1 Serie anlegen (${list.length} Termine)` : `${n} Serien anlegen (${list.length} Termine)`
          })()}
        </button>
      </div>
    </div>
  )
}
