import { useState, type FormEvent } from 'react'
import { SaveStatus, useAutoSave } from '../components/autosave'
import { WEEKDAY_NAMES, alignToRule, repeatLabel, today, unitLabel, weekOfMonth, weekdayOf, isLastWeekdayOfMonth, type MonthRule, type AssignMode, type Repeat, type RepeatUnit, type Task, type TaskDraft } from './schedule'

type Props = {
  members: string[]
  me: string
  nameOf: (uid: string) => string
  initial?: Task
  onSave: (draft: TaskDraft) => Promise<void>
  /** Beim Bearbeiten: jede Änderung direkt speichern (ohne Speichern-Knopf) */
  onAutoSave?: (draft: TaskDraft) => Promise<void>
  onDelete?: () => Promise<void>
  onCancel: () => void
}

const presets: { id: string; repeat: Repeat | null }[] = [
  { id: 'once', repeat: null },
  { id: 'd1', repeat: { every: 1, unit: 'day' } },
  { id: 'w1', repeat: { every: 1, unit: 'week' } },
  { id: 'w2', repeat: { every: 2, unit: 'week' } },
  { id: 'm1', repeat: { every: 1, unit: 'month' } },
]
const sameRepeat = (a: Repeat | null, b: Repeat | null) => (!a && !b) || (!!a && !!b && a.every === b.every && a.unit === b.unit)

export default function TaskForm({ members, me, nameOf, initial, onSave, onAutoSave, onDelete, onCancel }: Props) {
  const multi = members.length > 1
  const [title, setTitle] = useState(initial?.title ?? '')
  const [note, setNote] = useState(initial?.note ?? '')
  const [repeat, setRepeat] = useState<Repeat | null>(initial ? initial.repeat : { every: 1, unit: 'week' })
  const [irregular, setIrregular] = useState(initial?.irregular ?? false)
  const [custom, setCustom] = useState(() => !presets.some((p) => sameRepeat(p.repeat, initial ? initial.repeat : null)))
  const [everyText, setEveryText] = useState(String(initial?.repeat?.every ?? 3))
  const [unit, setUnit] = useState<RepeatUnit>(initial?.repeat?.unit ?? 'day')
  const [due, setDue] = useState(initial ? (initial.due ?? '') : today())
  const [fixedRhythm, setFixedRhythm] = useState(initial?.fixedRhythm ?? true)
  // Feste Tage: Wochentage bzw. Monatsregel (Vorgabe aus dem Startdatum)
  const startDate = (initial?.due ?? due) || today()
  const [weekdays, setWeekdays] = useState<number[]>(initial?.repeat?.weekdays ?? [weekdayOf(startDate)])
  const [monthRule, setMonthRule] = useState<MonthRule>(
    initial?.repeat?.monthRule ?? { kind: 'day', day: Number(startDate.slice(8, 10)) },
  )
  const [mode, setMode] = useState<AssignMode>(initial?.assignMode ?? (multi ? 'rotate' : 'fixed'))
  const [assignee, setAssignee] = useState(initial?.assignee ?? me)
  const [rotation, setRotation] = useState<string[]>(() => {
    const r = (initial?.rotation ?? []).filter((u) => members.includes(u))
    return r.length >= 2 ? r : members
  })
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const every = Math.max(1, Math.min(365, parseInt(everyText, 10) || 1))
  const baseRepeat: Repeat | null = irregular ? null : custom ? { every, unit } : repeat ? { every: repeat.every, unit: repeat.unit } : null
  const effectiveRepeat: Repeat | null =
    baseRepeat && fixedRhythm && baseRepeat.unit === 'week' && weekdays.length
      ? { ...baseRepeat, weekdays: [...weekdays].sort() }
      : baseRepeat && fixedRhythm && baseRepeat.unit === 'month'
        ? { ...baseRepeat, monthRule }
        : baseRepeat
  // Für die Monatsregel „n-ter Wochentag“: Vorschlag passend zum gewählten Datum
  const refDate = due || today()
  const weekdayRuleFromDate: MonthRule = {
    kind: 'weekday',
    week: isLastWeekdayOfMonth(refDate) && weekOfMonth(refDate) >= 4 ? -1 : Math.min(4, weekOfMonth(refDate)),
    weekday: weekdayOf(refDate),
  }
  const effectiveMode: AssignMode = multi ? mode : 'fixed'
  // Beim Abwechseln: wer ist (als Nächstes) dran?
  const rotationAssignee = rotation.includes(assignee) ? assignee : rotation[0]

  function buildDraft(): TaskDraft | null {
    if (!title.trim()) return null
    const dueValue = due || null
    const start = effectiveRepeat && !dueValue ? today() : dueValue
    // Bei festen Tagen auf den ersten passenden Tag ab dem gewählten Datum legen
    const aligned = start && effectiveRepeat && fixedRhythm ? alignToRule(effectiveRepeat, start) : start
    return {
      title: title.trim(),
      note: note.trim(),
      due: aligned,
      repeat: effectiveRepeat,
      irregular: !effectiveRepeat && irregular,
      fixedRhythm: !!effectiveRepeat && fixedRhythm,
      anchor: effectiveRepeat && fixedRhythm ? (aligned ?? today()) : null,
      assignMode: effectiveMode,
      assignee: effectiveMode === 'anyone' ? null : effectiveMode === 'rotate' ? rotationAssignee : assignee,
      rotation: effectiveMode === 'rotate' ? rotation : [],
      createdBy: initial?.createdBy ?? me,
    }
  }
  const draft = buildDraft()
  const auto = !!initial && !!onAutoSave
  const { state: saveState } = useAutoSave(auto ? draft : null, onAutoSave)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (auto) {
      ;(document.activeElement as HTMLElement | null)?.blur()
      return
    }
    if (!draft || busy) return
    setBusy(true)
    try {
      await onSave(draft)
    } finally {
      setBusy(false)
    }
  }

  function moveInRotation(uid: string, dir: -1 | 1) {
    const i = rotation.indexOf(uid)
    const j = i + dir
    if (j < 0 || j >= rotation.length) return
    const next = [...rotation]
    ;[next[i], next[j]] = [next[j], next[i]]
    setRotation(next)
  }

  return (
    <form className="card stack task-form" onSubmit={submit}>
      <h2>{initial ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'}</h2>
      <input autoFocus={!initial} placeholder="Was ist zu tun? (z. B. Bad putzen)" value={title} onChange={(e) => setTitle(e.target.value)} />

      <span className="field-label">Wie oft?</span>
      <div className="chips">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`chip ${!irregular && !custom && sameRepeat(repeat, p.repeat) ? 'active' : ''}`}
            onClick={() => {
              setIrregular(false)
              setCustom(false)
              setRepeat(p.repeat)
            }}
          >
            {repeatLabel(p.repeat)}
          </button>
        ))}
        <button
          type="button"
          className={`chip ${irregular ? 'active' : ''}`}
          onClick={() => {
            setIrregular(true)
            setCustom(false)
          }}
        >
          unregelmäßig
        </button>
        <button
          type="button"
          className={`chip ${!irregular && custom ? 'active' : ''}`}
          onClick={() => {
            setIrregular(false)
            setCustom(true)
          }}
        >
          eigener Rhythmus …
        </button>
      </div>
      {irregular && (
        <p className="muted small">
          Beim Abhaken wählst du, wann es wieder dran ist. Erkennt die App einen Rhythmus, schlägt sie ihn vor.
        </p>
      )}
      {!irregular && custom && (
        <div className="every-row">
          <span>alle</span>
          <input inputMode="numeric" className="every-input" value={everyText} onChange={(e) => setEveryText(e.target.value.replace(/\D/g, ''))} />
          <select value={unit} onChange={(e) => setUnit(e.target.value as RepeatUnit)}>
            {(['day', 'week', 'month'] as const).map((u) => (
              <option key={u} value={u}>
                {unitLabel(u, every)}
              </option>
            ))}
          </select>
        </div>
      )}

      <label className="field">
        {effectiveRepeat ? 'Nächstes Mal fällig am' : 'Fällig am (optional)'}
        <div className="date-row">
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          {!effectiveRepeat && due && (
            <button type="button" className="link" onClick={() => setDue('')}>
              ohne Datum
            </button>
          )}
        </div>
      </label>
      {effectiveRepeat && (
        <label className="toggle-row">
          <input type="checkbox" checked={fixedRhythm} onChange={(e) => setFixedRhythm(e.target.checked)} />
          <span>
            Fester Termin
            <span className="muted small">
              {fixedRhythm
                ? ' – z. B. immer dienstags, egal wann es erledigt wurde'
                : ` – der nächste Termin zählt ab dem Tag, an dem es erledigt wurde`}
            </span>
          </span>
        </label>
      )}
      {baseRepeat && fixedRhythm && baseRepeat.unit === 'week' && (
        <>
          <span className="field-label">An welchen Tagen?</span>
          <div className="chips weekday-chips">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button
                key={d}
                type="button"
                className={`chip ${weekdays.includes(d) ? 'active' : ''}`}
                onClick={() =>
                  setWeekdays(weekdays.includes(d) ? (weekdays.length > 1 ? weekdays.filter((x) => x !== d) : weekdays) : [...weekdays, d])
                }
              >
                {WEEKDAY_NAMES[d].slice(0, 2)}
              </button>
            ))}
          </div>
        </>
      )}
      {baseRepeat && fixedRhythm && baseRepeat.unit === 'month' && (
        <>
          <span className="field-label">An welchem Tag im Monat?</span>
          <div className="segmented">
            <button
              type="button"
              className={monthRule.kind === 'day' ? 'active' : ''}
              onClick={() => setMonthRule({ kind: 'day', day: Number(refDate.slice(8, 10)) })}
            >
              Datum
            </button>
            <button
              type="button"
              className={monthRule.kind === 'weekday' ? 'active' : ''}
              onClick={() => setMonthRule(weekdayRuleFromDate)}
            >
              Wochentag
            </button>
          </div>
          {monthRule.kind === 'day' ? (
            <div className="every-row">
              <span>am</span>
              <select value={monthRule.day} onChange={(e) => setMonthRule({ kind: 'day', day: Number(e.target.value) })}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {d}.
                  </option>
                ))}
              </select>
              <span>des Monats</span>
            </div>
          ) : (
            <div className="every-row">
              <span>am</span>
              <select value={monthRule.week} onChange={(e) => setMonthRule({ ...monthRule, week: Number(e.target.value) })}>
                <option value={1}>1.</option>
                <option value={2}>2.</option>
                <option value={3}>3.</option>
                <option value={4}>4.</option>
                <option value={-1}>letzten</option>
              </select>
              <select value={monthRule.weekday} onChange={(e) => setMonthRule({ ...monthRule, weekday: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <option key={d} value={d}>
                    {WEEKDAY_NAMES[d]}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      )}
      {effectiveRepeat && fixedRhythm && <p className="muted small">Rhythmus: {repeatLabel(effectiveRepeat)}</p>}

      {multi && (
        <>
          <span className="field-label">Wer macht das?</span>
          <div className="segmented">
            <button type="button" className={mode === 'rotate' ? 'active' : ''} onClick={() => setMode('rotate')}>
              Abwechselnd
            </button>
            <button type="button" className={mode === 'fixed' ? 'active' : ''} onClick={() => setMode('fixed')}>
              Feste Person
            </button>
            <button type="button" className={mode === 'anyone' ? 'active' : ''} onClick={() => setMode('anyone')}>
              Wer Zeit hat
            </button>
          </div>
          {mode === 'fixed' && (
            <div className="chips">
              {members.map((m) => (
                <button key={m} type="button" className={`chip ${assignee === m ? 'active' : ''}`} onClick={() => setAssignee(m)}>
                  {nameOf(m)}
                </button>
              ))}
            </div>
          )}
          {mode === 'rotate' && (
            <div className="stack rotation">
              <p className="muted small">
                Nach jedem Erledigen ist die nächste Person dran. Tippe an, wer {initial ? 'gerade' : 'zuerst'} dran ist.
              </p>
              {rotation.map((m, i) => (
                <div key={m} className="rotation-row">
                  <button type="button" className={`chip ${rotationAssignee === m ? 'active' : ''}`} onClick={() => setAssignee(m)}>
                    {i + 1}. {nameOf(m)} {rotationAssignee === m ? '· ist dran' : ''}
                  </button>
                  {members.length > 2 && (
                    <span>
                      <button type="button" className="icon-btn" disabled={i === 0} onClick={() => moveInRotation(m, -1)}>
                        ▲
                      </button>
                      <button type="button" className="icon-btn" disabled={i === rotation.length - 1} onClick={() => moveInRotation(m, 1)}>
                        ▼
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <label className="field">
        Notiz (optional)
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. auch Spiegel und Armaturen" />
      </label>

      {auto ? (
        <>
          <SaveStatus state={saveState} invalid={draft ? undefined : 'Ohne Titel wird nicht gespeichert'} />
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
      {onDelete &&
        (confirmDelete ? (
          <div className="form-actions">
            <button type="button" onClick={() => setConfirmDelete(false)}>
              Doch nicht
            </button>
            <button type="button" className="danger-btn" onClick={onDelete}>
              Wirklich löschen
            </button>
          </div>
        ) : (
          <button type="button" className="link danger-text" onClick={() => setConfirmDelete(true)}>
            Aufgabe löschen
          </button>
        ))}
    </form>
  )
}
