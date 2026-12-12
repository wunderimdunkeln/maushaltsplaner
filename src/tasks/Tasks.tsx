import Icon from '../components/Icon'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { db } from '../firebase'
import { noteTask } from '../notifications'
import { useMembers } from '../members'
import { useSession } from '../session'
import { findSuggestions, gapToRepeat, nextPeople, patternKey, typicalGap, type PatternState, type Suggestion } from '../../api/_lib/patterns'
import TaskForm from './TaskForm'
import SwipeItem from '../components/SwipeItem'
import Reminders from './Reminders'
import {
  addDays,
  addRepeat,
  agoLabel,
  dueLabel,
  groupTasks,
  nextAssignee,
  nextDue,
  repeatLabel,
  today,
  type LogEntry,
  type Task,
  type TaskDraft,
} from './schedule'
import './tasks.css'
import { VacationBanner } from '../household/vacation'
import { useDeepLink } from '../deepLink'
import { useBack } from '../backButton'

type View = { type: 'list' } | { type: 'new' } | { type: 'edit'; task: Task }
type Filter = 'all' | string // 'all' oder uid
type Undo = { text: string; taskId: string; prev: Partial<Task>; logId?: string; restore?: Omit<Task, 'id'> }

const STATE_FIELDS = ['due', 'assignee', 'done', 'lastDone'] as const

function normalize(id: string, d: Record<string, unknown>): Task {
  return {
    id,
    title: String(d.title ?? ''),
    note: String(d.note ?? ''),
    due: (d.due as string) ?? null,
    repeat: (d.repeat as Task['repeat']) ?? null,
    irregular: !d.repeat && !!d.irregular,
    rhythmDeclined: (d.rhythmDeclined as number) ?? null,
    fixedRhythm: !!d.fixedRhythm,
    anchor: (d.anchor as string) ?? null,
    assignMode: (d.assignMode as Task['assignMode']) ?? 'anyone',
    assignee: (d.assignee as string) ?? null,
    rotation: (d.rotation as string[]) ?? [],
    done: !!d.done,
    lastDone: (d.lastDone as Task['lastDone']) ?? null,
    createdBy: String(d.createdBy ?? ''),
  }
}

export default function Tasks() {
  const [mode, setMode] = useState<'tasks' | 'reminders'>(() =>
    sessionStorage.getItem('tasks-mode') === 'reminders' ? 'reminders' : 'tasks',
  )
  const pick = (m: 'tasks' | 'reminders') => {
    setMode(m)
    sessionStorage.setItem('tasks-mode', m)
  }
  // Aus der Suche: #aufgaben/<id> öffnet die Aufgabe, #aufgaben/erinnerungen die Erinnerungen
  const [openId, setOpenId] = useState<string | null>(null)
  useDeepLink('aufgaben', (rest) => {
    if (rest === 'erinnerungen') return pick('reminders')
    pick('tasks')
    setOpenId(rest)
  })
  return (
    <div className="stack">
      <div className="segmented">
        <button className={mode === 'tasks' ? 'active' : ''} onClick={() => pick('tasks')}>
          Aufgaben
        </button>
        <button className={mode === 'reminders' ? 'active' : ''} onClick={() => pick('reminders')}>
          Erinnerungen
        </button>
      </div>
      <VacationBanner />
      {mode === 'tasks' ? <TaskList openId={openId} onOpened={() => setOpenId(null)} /> : <Reminders />}
    </div>
  )
}

function TaskList({ openId, onOpened }: { openId: string | null; onOpened: () => void }) {
  const { hid, me, members, nameOf } = useMembers()
  const [tasks, setTasks] = useState<Task[]>([])
  const [log, setLog] = useState<LogEntry[]>([])
  const [view, setView] = useState<View>({ type: 'list' })
  useBack(view.type !== 'list', () => setView({ type: 'list' }))
  useEffect(() => {
    if (!openId) return
    const t = tasks.find((x) => x.id === openId)
    if (!t) return // Aufgaben noch nicht geladen
    setView({ type: 'edit', task: t })
    onOpened()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, tasks])
  const [filter, setFilter] = useState<Filter>('all')
  const [showDone, setShowDone] = useState(false)
  const [showLog, setShowLog] = useState(false)
  const [undo, setUndo] = useState<Undo | null>(null)
  const [quick, setQuick] = useState<string | null>(null)
  // Unregelmäßige Aufgabe gerade abgehakt: nach dem nächsten Datum fragen
  const [askNext, setAskNext] = useState<string | null>(null)
  const [nextDate, setNextDate] = useState('')
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const now = today()

  const col = collection(db, 'households', hid, 'tasks')
  const logCol = collection(db, 'households', hid, 'taskLog')

  useEffect(
    () => onSnapshot(collection(db, 'households', hid, 'tasks'), (snap) => setTasks(snap.docs.map((d) => normalize(d.id, d.data())))),
    [hid],
  )
  // Verlauf des letzten Jahres (Zähler „letzte 30 Tage“ und Mustererkennung)
  const since = addDays(now, -365)
  const since30 = addDays(now, -30)
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'households', hid, 'taskLog'), where('date', '>=', since), orderBy('date', 'desc')),
        (snap) => setLog(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as LogEntry)),
      ),
    [hid, since],
  )

  const open = useMemo(() => tasks.filter((t) => !t.done), [tasks])
  const visible = useMemo(
    () => (filter === 'all' ? open : open.filter((t) => t.assignee === filter || t.assignMode === 'anyone')),
    [open, filter],
  )
  const groups = useMemo(() => groupTasks(visible, now), [visible, now])
  const doneOnce = useMemo(
    () => tasks.filter((t) => t.done).sort((a, b) => (b.lastDone?.date ?? '').localeCompare(a.lastDone?.date ?? '')),
    [tasks],
  )
  const counts = useMemo(() => {
    const c: Record<string, number> = Object.fromEntries(members.map((m) => [m, 0]))
    for (const e of log) if (e.date >= since30 && e.by in c) c[e.by]++
    return c
  }, [log, members, since30])
  // Unregelmäßige Aufgaben: wann könnte etwas wieder dran sein?
  const { household } = useSession()
  const patternStates = (household as { taskPatterns?: Record<string, PatternState> } | null)?.taskPatterns
  const suggestions = useMemo(() => {
    const skip = new Set(tasks.filter((t) => !t.done || t.repeat).map((t) => patternKey(t.title)))
    return findSuggestions(log, now, skip, patternStates ?? {})
  }, [log, tasks, now, patternStates])

  // Unregelmäßige Aufgaben mit erkanntem Rhythmus (aus allen Erledigungen mit gleichem Titel)
  const rhythms = useMemo(() => {
    const out: Record<string, { every: number; count: number }> = {}
    for (const t of tasks) {
      if (!t.irregular || t.done) continue
      const key = patternKey(t.title)
      const dates = log.filter((e) => patternKey(e.title) === key).map((e) => e.date)
      const every = typicalGap(dates)
      if (every) out[t.id] = { every, count: new Set(dates).size }
    }
    return out
  }, [tasks, log])
  const rhythmOffers = tasks.filter((t) => {
    const r = rhythms[t.id]
    return r && t.id !== askNext && !(t.rhythmDeclined && r.count < t.rhythmDeclined + 3)
  })

  async function makeRegular(t: Task, every: number) {
    const repeat = gapToRepeat(every)
    const due = t.due ?? (t.lastDone ? addRepeat(t.lastDone.date, repeat) : now)
    await updateDoc(doc(col, t.id), { repeat, irregular: false, fixedRhythm: false, anchor: null, due, rhythmDeclined: null })
    if (askNext === t.id) setAskNext(null)
    showUndo({
      text: `„${t.title}“ jetzt ${repeatLabel(repeat)}`,
      taskId: t.id,
      prev: { repeat: null, irregular: true, fixedRhythm: t.fixedRhythm, anchor: t.anchor, due: t.due, rhythmDeclined: t.rhythmDeclined ?? null },
    })
  }

  async function setNext(t: Task, due: string | null, finished = false) {
    setAskNext(null)
    await updateDoc(doc(col, t.id), finished ? { done: true } : { due })
  }

  async function setPattern(key: string, state: PatternState) {
    await updateDoc(doc(db, 'households', hid), { [`taskPatterns.${key}`]: state })
  }

  async function acceptSuggestion(sg: Suggestion, recurring: boolean) {
    const draft: TaskDraft = {
      title: sg.title,
      note: '',
      due: now,
      repeat: recurring ? gapToRepeat(sg.every) : null,
      // Taucht immer wieder auf: als unregelmäßige Aufgabe anlegen, damit die App den Rhythmus lernt
      irregular: !recurring,
      fixedRhythm: false,
      anchor: null,
      // Dran ist, wer es beim letzten Mal nicht gemacht hat; bei Wiederholung danach abwechselnd
      ...(() => {
        const next = nextPeople(sg, members)
        if (next.length !== 1) return { assignMode: 'anyone' as const, assignee: null, rotation: [] as string[] }
        return recurring && members.length > 1
          ? { assignMode: 'rotate' as const, assignee: next[0], rotation: members }
          : { assignMode: 'fixed' as const, assignee: next[0], rotation: [] as string[] }
      })(),
      createdBy: me,
    }
    await addDoc(col, { ...draft, done: false, lastDone: null, createdAt: serverTimestamp() })
    noteTask(hid, sg.title)
  }

  const myOpenToday = open.filter((t) => t.due && t.due <= now && (t.assignee === me || t.assignMode === 'anyone')).length

  function showUndo(u: Undo) {
    clearTimeout(undoTimer.current)
    setUndo(u)
    undoTimer.current = setTimeout(() => setUndo(null), 6000)
  }

  const snapshotOf = (t: Task): Partial<Task> => Object.fromEntries(STATE_FIELDS.map((k) => [k, t[k]]))

  async function complete(t: Task) {
    const batch = writeBatch(db)
    const logRef = doc(logCol)
    const changes: Partial<Task> = t.repeat
      ? { due: nextDue(t, now), assignee: nextAssignee(t, me, members), lastDone: { by: me, date: now } }
      : t.irregular
        ? { due: null, assignee: nextAssignee(t, me, members), lastDone: { by: me, date: now } }
        : { done: true, lastDone: { by: me, date: now } }
    batch.update(doc(col, t.id), changes)
    batch.set(logRef, { taskId: t.id, title: t.title, by: me, date: now, at: serverTimestamp() })
    await batch.commit()
    let text = `„${t.title}“ erledigt`
    if (t.repeat && changes.due) {
      text += ` · nächstes Mal ${dueLabel(changes.due, now)}`
      if (t.assignMode === 'rotate' && changes.assignee) text += changes.assignee === me ? ', dann bist du wieder dran' : `, dann ist ${nameOf(changes.assignee)} dran`
    }
    if (t.irregular) {
      const r = rhythms[t.id]
      setNextDate(addDays(now, r ? r.every : 7))
      setAskNext(t.id)
      if (t.assignMode === 'rotate' && changes.assignee && changes.assignee !== me) text += `, nächstes Mal ist ${nameOf(changes.assignee)} dran`
    }
    showUndo({ text, taskId: t.id, prev: snapshotOf(t), logId: logRef.id })
  }

  async function skip(t: Task) {
    await updateDoc(doc(col, t.id), { due: nextDue(t, now) })
    showUndo({ text: `„${t.title}“ übersprungen`, taskId: t.id, prev: snapshotOf(t) })
  }

  async function handOver(t: Task, to: string) {
    await updateDoc(doc(col, t.id), { assignee: to })
    showUndo({ text: `„${t.title}“ an ${to === me ? 'dich' : nameOf(to)} abgegeben`, taskId: t.id, prev: snapshotOf(t) })
  }

  async function reopen(t: Task) {
    await updateDoc(doc(col, t.id), { done: false })
  }

  async function revert() {
    if (!undo) return
    clearTimeout(undoTimer.current)
    const u = undo
    setUndo(null)
    if (askNext === u.taskId) setAskNext(null)
    const batch = writeBatch(db)
    if (u.restore) batch.set(doc(col, u.taskId), { ...u.restore, createdAt: serverTimestamp() })
    else batch.update(doc(col, u.taskId), u.prev)
    if (u.logId) batch.delete(doc(logCol, u.logId))
    await batch.commit()
  }

  async function save(draft: TaskDraft, id?: string) {
    if (id) await updateDoc(doc(col, id), { ...draft, updatedAt: serverTimestamp() })
    else {
      await addDoc(col, { ...draft, done: false, lastDone: null, createdAt: serverTimestamp() })
      noteTask(hid, draft.title)
    }
    setView({ type: 'list' })
  }

  async function remove(id: string) {
    const t = tasks.find((x) => x.id === id)
    await deleteDoc(doc(col, id))
    setView({ type: 'list' })
    if (t) {
      const { id: _id, ...rest } = t
      void _id
      showUndo({ text: `„${t.title}“ gelöscht`, taskId: id, prev: {}, restore: rest })
    }
  }

  if (view.type !== 'list') {
    const initial = view.type === 'edit' ? view.task : undefined
    return (
      <TaskForm
        members={members}
        me={me}
        nameOf={nameOf}
        initial={initial}
        onSave={(d) => save(d, initial?.id)}
        onAutoSave={initial ? (d) => updateDoc(doc(col, initial.id), { ...d, updatedAt: serverTimestamp() }) : undefined}
        onDelete={initial ? () => remove(initial.id) : undefined}
        onCancel={() => setView({ type: 'list' })}
      />
    )
  }

  const other = (uid: string | null) => members.find((m) => m !== uid)

  return (
    <div className="stack tasks">
      {members.length > 1 && (
        <section className="card task-summary">
          <p className="balance-text">
            {myOpenToday === 0 ? <>Für dich steht heute nichts an <Icon e="🎉" /></> : `Heute ${myOpenToday === 1 ? 'steht 1 Aufgabe' : `stehen ${myOpenToday} Aufgaben`} für dich an`}
          </p>
          <p className="muted small">
            Letzte 30 Tage erledigt: {members.map((m) => `${nameOf(m)} ${counts[m]}`).join(' · ')}
          </p>
        </section>
      )}

      {(() => {
        const t = tasks.find((x) => x.id === askNext)
        if (!t) return null
        const r = rhythms[t.id]
        const quickPicks: [string, string][] = [
          ...(r ? ([[`wie üblich (${dueLabel(addDays(now, r.every), now)})`, addDays(now, r.every)]] as [string, string][]) : []),
          ['in 1 Woche', addDays(now, 7)],
          ['in 2 Wochen', addDays(now, 14)],
          ['in 1 Monat', addRepeat(now, { every: 1, unit: 'month' })],
        ]
        return (
          <section className="card stack suggestion">
            <p className="suggestion-text">
              <Icon e="📅" /> Wann ist <strong>{t.title}</strong> wieder dran?
            </p>
            <div className="chips">
              {quickPicks.map(([label, d]) => (
                <button key={label} className={`chip ${d === nextDate ? 'active' : ''}`} onClick={() => setNextDate(d)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="date-row">
              <input type="date" value={nextDate} min={now} onChange={(e) => setNextDate(e.target.value)} />
              <button className="primary" disabled={!nextDate} onClick={() => setNext(t, nextDate)}>
                Übernehmen
              </button>
            </div>
            {r && (
              <button className="chip" onClick={() => makeRegular(t, r.every)}>
                <Icon e="🔁" /> Ab jetzt {repeatLabel(gapToRepeat(r.every))}
              </button>
            )}
            <div className="chips">
              <button className="chip" onClick={() => setNext(t, null)}>
                Ohne Datum
              </button>
              <button className="chip" onClick={() => setNext(t, null, true)}>
                Wird nicht mehr gebraucht
              </button>
            </div>
          </section>
        )
      })()}

      {rhythmOffers.map((t) => {
        const r = rhythms[t.id]
        const rep = gapToRepeat(r.every)
        return (
          <section key={`rhythm-${t.id}`} className="card stack suggestion">
            <p className="suggestion-text">
              <Icon e="💡" /> <strong>{t.title}</strong> war bisher etwa alle {r.every} Tage dran. Soll die Aufgabe {repeatLabel(rep)} wiederkommen?
            </p>
            <div className="chips">
              <button className="chip active" onClick={() => makeRegular(t, r.every)}>
                <Icon e="🔁" /> Ja, {repeatLabel(rep)}
              </button>
              <button className="chip" onClick={() => updateDoc(doc(col, t.id), { rhythmDeclined: r.count })}>
                Unregelmäßig lassen
              </button>
            </div>
          </section>
        )
      })}

      {suggestions.map((sg) => (
        <section key={sg.key} className="card stack suggestion">
          <p className="suggestion-text">
            <Icon e="💡" /> <strong>{sg.title}</strong>? Das war zuletzt {agoLabel(sg.last, now)} dran, sonst etwa alle {sg.every} Tage.
            {members.length > 1 && sg.lastBy && (() => {
              const next = nextPeople(sg, members)
              return next.length === 1 ? (next[0] === me ? ' Diesmal wärst du dran.' : ` Diesmal wäre ${nameOf(next[0])} dran.`) : ''
            })()}
          </p>
          <div className="chips">
            <button className="chip active" onClick={() => acceptSuggestion(sg, false)}>
              Ja, für heute anlegen
            </button>
            <button className="chip" onClick={() => acceptSuggestion(sg, true)}>
              <Icon e="🔁" /> {repeatLabel(gapToRepeat(sg.every))} anlegen
            </button>
            <button className="chip" onClick={() => setPattern(sg.key, { snoozeUntil: addDays(now, Math.max(2, Math.ceil(sg.every / 3))) })}>
              Später
            </button>
            <button className="chip" onClick={() => setPattern(sg.key, { never: true })}>
              Nicht mehr fragen
            </button>
          </div>
        </section>
      ))}

      <div className="task-toolbar">
        {members.length > 1 ? (
          <div className="chips">
            <button className={`chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
              Alle
            </button>
            {members.map((m) => (
              <button key={m} className={`chip ${filter === m ? 'active' : ''}`} onClick={() => setFilter(m)}>
                {m === me ? 'Meine' : nameOf(m)}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <button className="primary" onClick={() => setView({ type: 'new' })}>
          + Aufgabe
        </button>
      </div>

      {open.length === 0 && (
        <p className="muted placeholder">
          Noch keine Aufgaben. Leg z. B. „Bad putzen“ alle 2 Wochen abwechselnd oder „Müll rausbringen“ jeden Dienstag an.
        </p>
      )}
      {open.length > 0 && groups.length === 0 && <p className="muted placeholder">Hier ist gerade nichts zu tun.</p>}

      {groups.map((g) => (
        <section key={g.id}>
          <h3 className={`group-title ${g.id === 'overdue' ? 'owe' : ''}`}>{g.label}</h3>
          <ul className="list card">
            {g.tasks.map((t) => (
              <TaskItem
                key={t.id}
                task={t}
                now={now}
                me={me}
                multi={members.length > 1}
                nameOf={nameOf}
                onDone={() => complete(t)}
                onSkip={t.repeat ? () => skip(t) : undefined}
                onHandOver={t.assignMode !== 'anyone' && other(t.assignee) ? () => handOver(t, other(t.assignee)!) : undefined}
                handOverTo={other(t.assignee)}
                onEdit={() => setView({ type: 'edit', task: t })}
                onDelete={() => remove(t.id)}
                quick={quick === t.id}
                onQuickOpen={() => setQuick(t.id)}
                onQuickClose={() => setQuick(null)}
                onQuickSave={async (title, due) => {
                  const changes: Partial<Task> = {}
                  if (title && title !== t.title) changes.title = title
                  if (due !== t.due && (due || !t.repeat)) changes.due = due
                  if (Object.keys(changes).length) {
                    await updateDoc(doc(col, t.id), changes)
                    showUndo({ text: `„${title || t.title}“ geändert`, taskId: t.id, prev: { title: t.title, due: t.due } })
                  }
                }}
              />
            ))}
          </ul>
        </section>
      ))}

      {doneOnce.length > 0 && (
        <section>
          <button className="link group-toggle" onClick={() => setShowDone(!showDone)}>
            {showDone ? '▾' : '▸'} Erledigte einmalige Aufgaben ({doneOnce.length})
          </button>
          {showDone && (
            <ul className="list card">
              {doneOnce.map((t) => (
                <li key={t.id} className="item checked task-item">
                  <button className="check" onClick={() => reopen(t)} aria-label="Wieder öffnen">
                    ✓
                  </button>
                  <span className="name">{t.title}</span>
                  <button className="icon-btn" onClick={() => deleteDoc(doc(col, t.id))} aria-label="Löschen">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {log.length > 0 && (
        <section>
          <button className="link group-toggle" onClick={() => setShowLog(!showLog)}>
            {showLog ? '▾' : '▸'} Verlauf
          </button>
          {showLog && (
            <ul className="list card">
              {log.slice(0, 40).map((e) => (
                <li key={e.id} className="item small">
                  <span className="name">{e.title}</span>
                  <span className="muted">
                    {nameOf(e.by)} · {agoLabel(e.date, now)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {undo && (
        <div className="toast">
          <span>{undo.text}</span>
          <button className="link" onClick={revert}>
            Rückgängig
          </button>
        </div>
      )}
    </div>
  )
}

type ItemProps = {
  task: Task
  now: string
  me: string
  multi: boolean
  nameOf: (uid: string) => string
  onDone: () => void
  onSkip?: () => void
  onHandOver?: () => void
  handOverTo?: string
  onEdit: () => void
  onDelete: () => void
  quick: boolean
  onQuickOpen: () => void
  onQuickClose: () => void
  onQuickSave: (title: string, due: string | null) => void
}

function TaskItem({ task: t, now, me, multi, nameOf, onDone, onSkip, onHandOver, handOverTo, onEdit, onDelete, quick, onQuickOpen, onQuickClose, onQuickSave }: ItemProps) {
  const [menu, setMenu] = useState(false)
  useBack(menu, () => setMenu(false))
  const quickForm = useRef<HTMLFormElement>(null)
  const lastSent = useRef('')
  // Schnellbearbeitung: Änderungen sofort speichern, Schließen per Enter oder Tippen daneben
  function saveQuick(close: boolean) {
    const f = quickForm.current?.elements
    if (f) {
      const title = (f.namedItem('taskTitle') as HTMLInputElement).value.trim()
      const due = (f.namedItem('taskDue') as HTMLInputElement).value || null
      const key = `${title}|${due}`
      if (key !== lastSent.current) {
        lastSent.current = key
        onQuickSave(title, due)
      }
    }
    if (close) onQuickClose()
  }
  const saveQuickRef = useRef(saveQuick)
  useLayoutEffect(() => {
    saveQuickRef.current = saveQuick
  })
  useEffect(() => {
    if (!quick) return
    lastSent.current = `${t.title}|${t.due ?? null}`
    const onDown = (e: PointerEvent) => {
      if (!quickForm.current?.contains(e.target as Node)) saveQuickRef.current(true)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick])
  const who =
    !multi ? null : t.assignMode === 'anyone' ? 'wer Zeit hat' : t.assignee ? (t.assignee === me ? 'du' : nameOf(t.assignee)) : null
  const overdue = !!t.due && t.due < now
  return (
    <SwipeItem
      className={`item task-item ${t.assignee === me ? 'mine' : ''}`}
      enabled={!quick}
      onSwipe={onDone}
      onSwipeLeft={() => {
        setMenu(false)
        onQuickOpen()
      }}
    >
      <button className="check" onClick={onDone} aria-label="Erledigt" />
      {quick ? (
        <form
          ref={quickForm}
          className="quick-edit"
          onSubmit={(e) => {
            e.preventDefault()
            saveQuick(true)
          }}
        >
          <input
            name="taskTitle"
            defaultValue={t.title}
            placeholder="Aufgabe"
            autoComplete="off"
            enterKeyHint="done"
            autoFocus
            onBlur={() => saveQuick(false)}
          />
          <input name="taskDue" type="date" defaultValue={t.due ?? ''} className="quick-date" onChange={() => saveQuick(false)} />
        </form>
      ) : (
      <div className="task-main" onClick={onEdit}>
        <span className="task-title"><span className="label">{t.title}</span></span>
        <span className="small muted">
          {t.due && <span className={overdue ? 'owe' : ''}>{dueLabel(t.due, now)}</span>}
          {t.due && ' · '}
          {t.repeat ? <><Icon e="🔁" /> {repeatLabel(t.repeat)}</> : t.irregular ? '〰 unregelmäßig' : 'einmalig'}
          {who && (
            <>
              {' · '}
              <span className={`who ${t.assignee === me || t.assignMode === 'anyone' ? 'me' : ''}`}>
                {t.assignMode === 'rotate' ? '⇄ ' : ''}
                {who}
              </span>
            </>
          )}
        </span>
        {t.note && <span className="small muted task-note">{t.note}</span>}
      </div>
      )}
      {!quick && (
        <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Mehr">
          ⋯
        </button>
      )}
      {menu && (
        <div className="chips task-actions">
          {onHandOver && handOverTo && (
            <button className="chip" onClick={() => { setMenu(false); onHandOver() }}>
              ⇄ {handOverTo === me ? 'Selbst übernehmen' : `An ${nameOf(handOverTo)} abgeben`}
            </button>
          )}
          {onSkip && (
            <button className="chip" onClick={() => { setMenu(false); onSkip() }}>
              ⏭ Diesmal überspringen
            </button>
          )}
          <button className="chip danger" onClick={() => { setMenu(false); onDelete() }}>
            <Icon e="🗑" /> Löschen
          </button>
        </div>
      )}
    </SwipeItem>
  )
}
