import Icon from '../components/Icon'
import { useMemo, useState, type FormEvent } from 'react'
import { SaveStatus, useAutoSave } from '../components/autosave'
import {
  CATEGORIES,
  amountToInput,
  formatEuro,
  guessCategory,
  parseAmount,
  splitEqual,
  splitPercent,
  today,
  type CategoryId,
  type Expense,
  type Shares,
  type SplitMode,
} from './money'

export type ExpenseDraft = Omit<Expense, 'id'>

type Props = {
  members: string[]
  me: string
  nameOf: (uid: string) => string
  initial?: Expense
  onSave: (draft: ExpenseDraft) => Promise<void>
  /** Beim Bearbeiten: jede Änderung direkt speichern */
  onAutoSave?: (draft: ExpenseDraft) => Promise<void>
  onDelete?: () => Promise<void>
  onCancel: () => void
}

export default function ExpenseForm({ members, me, nameOf, initial, onSave, onAutoSave, onDelete, onCancel }: Props) {
  const [amountText, setAmountText] = useState(initial ? amountToInput(initial.amount) : '')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [category, setCategory] = useState<CategoryId | null>((initial?.category as CategoryId) ?? null)
  const [paidBy, setPaidBy] = useState(initial?.paidBy ?? me)
  const [date, setDate] = useState(initial?.date ?? today())
  const [mode, setMode] = useState<SplitMode>(initial?.splitMode ?? 'equal')
  // Gleich aufteilen: wer ist beteiligt?
  const [involved, setInvolved] = useState<string[]>(
    initial?.splitMode === 'equal' ? Object.keys(initial.shares).filter((u) => initial.shares[u] > 0) : members,
  )
  const [percents, setPercents] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      members.map((m) => [
        m,
        initial && initial.splitMode === 'percent'
          ? String(Math.round(((initial.shares[m] ?? 0) / initial.amount) * 100))
          : String(Math.round(100 / members.length)),
      ]),
    ),
  )
  const [exact, setExact] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      members.map((m) => [m, initial?.splitMode === 'exact' ? amountToInput(initial.shares[m] ?? 0) : '']),
    ),
  )
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const amount = parseAmount(amountText)
  const shownCategory = category ?? guessCategory(title)

  const { shares, problem } = useMemo((): { shares: Shares; problem: string } => {
    if (!amount) return { shares: {}, problem: 'Bitte einen Betrag eingeben.' }
    if (mode === 'equal') {
      if (involved.length === 0) return { shares: {}, problem: 'Mindestens eine Person muss beteiligt sein.' }
      return { shares: splitEqual(amount, members.filter((m) => involved.includes(m))), problem: '' }
    }
    if (mode === 'percent') {
      const p = Object.fromEntries(members.map((m) => [m, Number(percents[m]?.replace(',', '.') || 0)]))
      const sum = Object.values(p).reduce((a, b) => a + b, 0)
      if (Object.values(p).some((v) => Number.isNaN(v) || v < 0)) return { shares: {}, problem: 'Ungültige Prozentangabe.' }
      if (Math.abs(sum - 100) > 0.01) return { shares: {}, problem: `Zusammen ${sum} % statt 100 %.` }
      return { shares: splitPercent(amount, p), problem: '' }
    }
    const s: Shares = {}
    for (const m of members) {
      const v = exact[m]?.trim() ? parseAmount(exact[m]) : 0
      if (v === null) return { shares: {}, problem: `Ungültiger Betrag bei ${nameOf(m)}.` }
      if (v > 0) s[m] = v
    }
    const sum = Object.values(s).reduce((a, b) => a + b, 0)
    if (sum !== amount)
      return { shares: {}, problem: `Zusammen ${formatEuro(sum)}, es fehlen ${formatEuro(amount - sum)}.` }
    return { shares: s, problem: '' }
  }, [amount, mode, involved, percents, exact, members, nameOf])

  const draft: ExpenseDraft | null =
    problem || !amount || !title.trim()
      ? null
      : {
          kind: 'expense',
          title: title.trim(),
          amount,
          paidBy,
          shares,
          splitMode: mode,
          category: shownCategory,
          date,
          createdBy: initial?.createdBy ?? me,
        }
  const auto = !!initial && !!onAutoSave
  const { state: saveState } = useAutoSave(auto ? draft : null, onAutoSave)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (auto) {
      ;(document.activeElement as HTMLElement | null)?.blur()
      return
    }
    if (!draft) return
    setBusy(true)
    try {
      await onSave(draft)
    } finally {
      setBusy(false)
    }
  }

  const others = members.filter((m) => m !== paidBy)

  return (
    <form className="card stack costs-form" onSubmit={submit}>
      <h2>{initial ? 'Ausgabe bearbeiten' : 'Neue Ausgabe'}</h2>
      <div className="amount-row">
        <input
          className="amount-input"
          placeholder="0,00"
          inputMode="decimal"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          autoFocus={!initial}
        />
        <span className="amount-euro">€</span>
      </div>
      <input placeholder="Wofür? (z. B. Rewe, Miete, Kino)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="chips">
        {CATEGORIES.map((c) => (
          <button
            type="button"
            key={c.id}
            className={c.id === shownCategory ? 'chip active' : 'chip'}
            onClick={() => setCategory(c.id)}
          >
            <Icon e={c.icon} /> {c.label}
          </button>
        ))}
      </div>

      <label className="field-label">Bezahlt von</label>
      <div className="segmented">
        {members.map((m) => (
          <button type="button" key={m} className={m === paidBy ? 'active' : ''} onClick={() => setPaidBy(m)}>
            {m === me ? 'Mir' : nameOf(m)}
          </button>
        ))}
      </div>

      <label className="field-label">Aufteilung</label>
      <div className="segmented">
        <button type="button" className={mode === 'equal' ? 'active' : ''} onClick={() => setMode('equal')}>
          Gleich
        </button>
        <button type="button" className={mode === 'percent' ? 'active' : ''} onClick={() => setMode('percent')}>
          Prozent
        </button>
        <button type="button" className={mode === 'exact' ? 'active' : ''} onClick={() => setMode('exact')}>
          Beträge
        </button>
      </div>

      {mode === 'equal' && (
        <div className="stack split-list">
          {members.map((m) => (
            <label key={m} className="split-row">
              <input
                type="checkbox"
                checked={involved.includes(m)}
                onChange={(e) =>
                  setInvolved(e.target.checked ? [...involved, m] : involved.filter((x) => x !== m))
                }
              />
              <span className="split-name">{m === me ? 'Ich' : nameOf(m)}</span>
              <span className="muted">{shares[m] ? formatEuro(shares[m]) : '–'}</span>
            </label>
          ))}
          {members.length === 2 && others.length === 1 && (
            <button type="button" className="link small" onClick={() => setInvolved(others)}>
              Ganz für {others[0] === me ? 'mich' : nameOf(others[0])} (wird komplett zurückgezahlt)
            </button>
          )}
        </div>
      )}
      {mode === 'percent' && (
        <div className="stack split-list">
          {members.map((m) => (
            <div key={m} className="split-row">
              <span className="split-name">{m === me ? 'Ich' : nameOf(m)}</span>
              <input
                className="split-input"
                inputMode="decimal"
                value={percents[m] ?? ''}
                onChange={(e) => {
                  const next = { ...percents, [m]: e.target.value }
                  // Bei zwei Personen den Rest automatisch auf die andere setzen
                  if (members.length === 2) {
                    const other = members.find((x) => x !== m)!
                    const v = Number(e.target.value.replace(',', '.'))
                    if (!Number.isNaN(v) && v >= 0 && v <= 100) next[other] = String(100 - v)
                  }
                  setPercents(next)
                }}
              />
              <span className="muted">%</span>
            </div>
          ))}
        </div>
      )}
      {mode === 'exact' && (
        <div className="stack split-list">
          {members.map((m) => (
            <div key={m} className="split-row">
              <span className="split-name">{m === me ? 'Ich' : nameOf(m)}</span>
              <input
                className="split-input"
                inputMode="decimal"
                placeholder="0,00"
                value={exact[m] ?? ''}
                onChange={(e) => {
                  const next = { ...exact, [m]: e.target.value }
                  if (members.length === 2 && amount) {
                    const other = members.find((x) => x !== m)!
                    const v = parseAmount(e.target.value)
                    if (v !== null && v <= amount) next[other] = amountToInput(amount - v)
                  }
                  setExact(next)
                }}
              />
              <span className="muted">€</span>
            </div>
          ))}
        </div>
      )}
      {amount && problem && <p className="error small">{problem}</p>}

      <label className="field-label">Datum</label>
      <input type="date" value={date} max="2100-12-31" onChange={(e) => setDate(e.target.value || today())} />

      {auto ? (
        <>
          <SaveStatus state={saveState} invalid={draft ? undefined : 'Noch nicht gespeichert – bitte Angaben vervollständigen'} />
          <button type="button" className="primary" onClick={onCancel}>
            Fertig
          </button>
        </>
      ) : (
        <div className="form-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button className="primary" disabled={busy || !!problem || !title.trim()}>
            Hinzufügen
          </button>
        </div>
      )}
      {onDelete &&
        (confirmDelete ? (
          <button type="button" className="danger-btn" onClick={onDelete}>
            Wirklich löschen?
          </button>
        ) : (
          <button type="button" className="link danger-text small" onClick={() => setConfirmDelete(true)}>
            Ausgabe löschen
          </button>
        ))}
    </form>
  )
}
