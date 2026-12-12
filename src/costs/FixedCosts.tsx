import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { SaveStatus, useAutoSave } from '../components/autosave'
import { db } from '../firebase'
import { useMembers } from '../members'
import { useSession } from '../session'
import {
  FIXED_ICONS,
  FIXED_SUGGESTIONS,
  INTERVALS,
  effectiveKey,
  formatPercents,
  iconFor,
  monthly,
  monthlyShares,
  percentsOf,
  plan,
  rentItem,
  resolveKey,
  salaryKey,
  type FixedItem,
  type FixedSettings,
  type FixedSplit,
  type KeyFrom,
  type Interval,
  type Transfer,
} from './fixed'
import { amountToInput, formatEuro, parseAmount } from './money'
import { useScreenScroll } from './useScreenScroll'
import { useBack } from '../backButton'

type View = { type: 'list' } | { type: 'new' } | { type: 'edit'; item: FixedItem } | { type: 'settings' }

const NEW_TRANSFER = '__new__'

export default function FixedCosts() {
  const { hid, me, members, nameOf } = useMembers()
  const { household } = useSession()
  const stored = (household as { costs?: { fixed?: FixedSettings } } | null)?.costs?.fixed
  const rawSettings: FixedSettings = useMemo(() => stored ?? {}, [stored])
  const [items, setItems] = useState<FixedItem[]>([])
  const [view, setView] = useState<View>({ type: 'list' })
  useBack(view.type !== 'list', () => setView({ type: 'list' }))
  useScreenScroll(view.type === 'list' ? 'fixed-list' : `fixed-${view.type}`, view.type === 'list' ? 'fixed-list' : undefined)

  const col = collection(db, 'households', hid, 'fixedCosts')
  const householdRef = doc(db, 'households', hid)

  useEffect(
    () =>
      onSnapshot(collection(db, 'households', hid, 'fixedCosts'), (snap) =>
        setItems(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as FixedItem)
            .sort((a, b) => monthly(b) - monthly(a) || a.title.localeCompare(b.title, 'de')),
        ),
      ),
    [hid],
  )

  // Standard-Schlüssel = Aufteilung der Miete (umstellbar auf einen eigenen Schlüssel)
  const resolved = useMemo(() => resolveKey(items, members, rawSettings), [items, members, rawSettings])
  const settings: FixedSettings = useMemo(() => ({ ...rawSettings, key: resolved.key }), [rawSettings, resolved])
  const plans = useMemo(() => plan(items, members, settings), [items, members, settings])
  const total = plans.reduce((s, p) => s + p.total, 0)
  const perPerson = useMemo(() => {
    const out: Record<string, number> = {}
    for (const p of plans) for (const [u, c] of Object.entries(p.perPerson)) out[u] = (out[u] ?? 0) + c
    return out
  }, [plans])
  const roundedSum = Object.values(perPerson).reduce((a, b) => a + b, 0)

  async function addTransfer(name: string): Promise<string> {
    const t: Transfer = { id: crypto.randomUUID().slice(0, 8), name }
    await updateDoc(householdRef, { 'costs.fixed.transfers': [...(settings.transfers ?? []), t] })
    return t.id
  }

  if (view.type === 'settings') {
    return (
      <FixedSettingsForm
        members={members}
        me={me}
        nameOf={nameOf}
        settings={rawSettings}
        rentKey={rentItem(items) ? percentsOf(rentItem(items)!, members) : null}
        items={items}
        onSave={async (key, keyFrom, salaries, transfers) => {
          await updateDoc(householdRef, {
            'costs.fixed.key': key,
            'costs.fixed.keyFrom': keyFrom,
            'costs.fixed.salaries': salaries,
            'costs.fixed.transfers': transfers,
          })
        }}
        onRound={(on) => updateDoc(householdRef, { 'costs.fixed.roundEuros': on })}
        onRemoveTransfer={async (id) => {
          await Promise.all(items.filter((i) => i.transferId === id).map((i) => updateDoc(doc(col, i.id), { transferId: null })))
        }}
        onClose={() => setView({ type: 'list' })}
      />
    )
  }

  if (view.type === 'new' || view.type === 'edit') {
    const initial = view.type === 'edit' ? view.item : undefined
    return (
      <FixedItemForm
        initial={initial}
        members={members}
        me={me}
        nameOf={nameOf}
        settings={settings}
        onAddTransfer={addTransfer}
        onCreate={async (d) => {
          await addDoc(col, { ...d, createdAt: serverTimestamp() })
          setView({ type: 'list' })
        }}
        onAutoSave={initial ? (d) => updateDoc(doc(col, initial.id), { ...d, updatedAt: serverTimestamp() }) : undefined}
        onDelete={
          initial
            ? async () => {
                await deleteDoc(doc(col, initial.id))
                setView({ type: 'list' })
              }
            : undefined
        }
        onClose={() => setView({ type: 'list' })}
      />
    )
  }

  const keyText = `${formatPercents(resolved.key, members)}${resolved.source === 'rent' ? ', wie Miete' : resolved.source === 'salary' ? ', nach Gehalt' : ''}`
  const who = (uid: string) => (uid === me ? 'Du' : nameOf(uid))

  return (
    <div className="stack">
      <section className="card stack balance-card">
        <p className="muted small">Fixkosten pro Monat</p>
        <p className="balance-text">
          <strong>{formatEuro(total)}</strong>
        </p>
        {total > 0 && (
          <p className="small fixed-people">
            {members.map((m) => (
              <span key={m}>
                {who(m)}: <strong>{formatEuro(perPerson[m] ?? 0)}</strong>
              </span>
            ))}
          </p>
        )}
        {total > 0 && settings.roundEuros && (
          <p className="muted small">
            Auf volle Euro gerundet
            {roundedSum !== total ? ` – zusammen ${formatEuro(roundedSum)} (${formatEuro(roundedSum - total)} mehr)` : ''}
          </p>
        )}
      </section>

      {items.length === 0 && (
        <p className="muted placeholder">
          Noch keine Fixkosten. Lege Posten wie Miete, Strom oder Internet an – sie werden nach eurem Schlüssel aufgeteilt.
        </p>
      )}

      {plans.map((p) => (
        <section key={p.transfer?.id ?? 'none'}>
          <div className="group-head">
            <h3 className="group-title">
              {p.transfer ? `💸 ${p.transfer.name}` : 'Ohne Überweisung'}
              {p.transfer?.to ? <span className="muted"> · an {p.transfer.to}</span> : null}
            </h3>
            <span className="group-title">{formatEuro(p.total)}</span>
          </div>
          {p.transfer && p.items.length > 0 && (
            <p className="small transfer-line">
              {members.map((m) => (
                <span key={m}>
                  {m === me ? 'Du überweist' : `${nameOf(m)} überweist`} <strong>{formatEuro(p.perPerson[m] ?? 0)}</strong>
                </span>
              ))}
            </p>
          )}
          {p.items.length === 0 ? (
            <p className="muted small">Noch keine Posten zugeordnet.</p>
          ) : (
            <ul className="list card">
              {p.items.map((item) => {
                const mine = monthlyShares(item, members, settings.key)[me] ?? 0
                const interval = INTERVALS.find((i) => i.id === item.interval)!
                return (
                  <li key={item.id} className="item expense" onClick={() => setView({ type: 'edit', item })}>
                    <span className="exp-icon">{item.icon}</span>
                    <span className="exp-main">
                      <span>{item.title}</span>
                      <span className="muted small">
                        {interval.id === 'monthly'
                          ? formatEuro(item.amount)
                          : `${formatEuro(item.amount)} ${interval.label.toLowerCase()} = ${formatEuro(monthly(item))}/Monat`}{' '}
                        · {formatPercents(percentsOf(item, members, settings.key), members)}
                      </span>
                    </span>
                    <span className="exp-delta small muted">
                      dein Anteil
                      <br />
                      <strong>{formatEuro(mine)}</strong>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ))}

      <button className="primary" onClick={() => setView({ type: 'new' })}>
        + Posten hinzufügen
      </button>
      <button className="link small" onClick={() => setView({ type: 'settings' })}>
        ⚙ Teilungsschlüssel ({keyText}) und Überweisungen
      </button>
    </div>
  )
}

type Draft = Omit<FixedItem, 'id'>

function FixedItemForm({
  initial,
  members,
  me,
  nameOf,
  settings,
  onAddTransfer,
  onCreate,
  onAutoSave,
  onDelete,
  onClose,
}: {
  initial?: FixedItem
  members: string[]
  me: string
  nameOf: (uid: string) => string
  settings: FixedSettings
  onAddTransfer: (name: string) => Promise<string>
  onCreate: (d: Draft) => Promise<void>
  onAutoSave?: (d: Draft) => Promise<void>
  onDelete?: () => Promise<void>
  onClose: () => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [icon, setIcon] = useState(initial?.icon ?? '')
  const [amountText, setAmountText] = useState(initial ? amountToInput(initial.amount) : '')
  const [interval, setIntervalId] = useState<Interval>(initial?.interval ?? 'monthly')
  const [split, setSplit] = useState<FixedSplit>(initial?.split ?? 'key')
  const [percents, setPercents] = useState<Record<string, string>>(() => {
    const p = initial?.percents ?? effectiveKey(members, settings.key)
    return Object.fromEntries(members.map((m) => [m, String(Math.round((p[m] ?? 0) * 10) / 10).replace('.', ',')]))
  })
  const [transferId, setTransferId] = useState<string>(initial?.transferId ?? settings.transfers?.[0]?.id ?? '')
  const [newTransfer, setNewTransfer] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)

  const amount = parseAmount(amountText)
  const shownIcon = icon || iconFor(title) || '💶'
  const percentNums = Object.fromEntries(members.map((m) => [m, Number((percents[m] ?? '').replace(',', '.'))]))
  const percentSum = Object.values(percentNums).reduce((a, b) => a + (Number.isNaN(b) ? 0 : b), 0)
  const percentOk = split !== 'custom' || (Math.abs(percentSum - 100) < 0.01 && Object.values(percentNums).every((v) => v >= 0))

  const draft: Draft | null =
    title.trim() && amount && percentOk && transferId !== NEW_TRANSFER
      ? {
          title: title.trim(),
          icon: shownIcon,
          amount,
          interval,
          split,
          ...(split === 'custom' ? { percents: percentNums } : {}),
          transferId: transferId || null,
        }
      : null

  const { state: saveState } = useAutoSave(initial && onAutoSave ? draft : null, onAutoSave)
  const preview = draft ? monthlyShares({ ...draft, id: '' }, members, settings.key) : null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (initial) {
      onClose()
      return
    }
    if (!draft) return
    setBusy(true)
    try {
      await onCreate(draft)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack costs-form" onSubmit={submit}>
      <h2>{initial ? 'Fixkosten bearbeiten' : 'Neuer Fixkosten-Posten'}</h2>
      {!initial && (
        <div className="chips">
          {FIXED_SUGGESTIONS.map((s) => (
            <button
              type="button"
              key={s.title}
              className={title === s.title ? 'chip active' : 'chip'}
              onClick={() => {
                setTitle(s.title)
                setIcon(s.icon)
                // Die Miete bekommt ihre eigene Aufteilung – sie ist der Standard-Schlüssel für alles andere
                if (s.title === 'Miete') setSplit('custom')
              }}
            >
              {s.icon} {s.title}
            </button>
          ))}
        </div>
      )}
      <input placeholder="Bezeichnung (z. B. Miete)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="amount-row">
        <input
          className="amount-input"
          placeholder="0,00"
          inputMode="decimal"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
        />
        <span className="amount-euro">€</span>
      </div>
      <div className="segmented">
        {INTERVALS.map((i) => (
          <button type="button" key={i.id} className={interval === i.id ? 'active' : ''} onClick={() => setIntervalId(i.id)}>
            {i.label}
          </button>
        ))}
      </div>
      {amount && interval !== 'monthly' && <p className="muted small">= {formatEuro(monthly({ amount, interval }))} pro Monat</p>}

      <label className="field-label">Aufteilung</label>
      <div className="segmented">
        <button type="button" className={split === 'key' ? 'active' : ''} onClick={() => setSplit('key')}>
          Schlüssel {formatPercents(effectiveKey(members, settings.key), members).replace(/ /g, '')}
        </button>
        <button type="button" className={split === 'equal' ? 'active' : ''} onClick={() => setSplit('equal')}>
          Halbe-halbe
        </button>
        <button type="button" className={split === 'custom' ? 'active' : ''} onClick={() => setSplit('custom')}>
          Eigene %
        </button>
      </div>
      {split === 'custom' && (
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
                  if (members.length === 2) {
                    const other = members.find((x) => x !== m)!
                    const v = Number(e.target.value.replace(',', '.'))
                    if (!Number.isNaN(v) && v >= 0 && v <= 100) next[other] = String(Math.round((100 - v) * 10) / 10).replace('.', ',')
                  }
                  setPercents(next)
                }}
              />
              <span className="muted">%</span>
            </div>
          ))}
          {!percentOk && <p className="error small">Zusammen {percentSum} % statt 100 %.</p>}
        </div>
      )}
      {preview && (
        <p className="muted small">
          Pro Monat:{' '}
          {members.map((m, i) => (
            <span key={m}>
              {i > 0 && ' · '}
              {m === me ? 'du' : nameOf(m)} {formatEuro(preview[m] ?? 0)}
            </span>
          ))}
        </p>
      )}

      <label className="field-label">Überweisung</label>
      <select value={transferId} onChange={(e) => setTransferId(e.target.value)}>
        <option value="">Keine eigene Überweisung</option>
        {(settings.transfers ?? []).map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
        <option value={NEW_TRANSFER}>+ Neue Überweisung …</option>
      </select>
      {transferId === NEW_TRANSFER && (
        <div className="add-row inline">
          <input
            placeholder="Name, z. B. Miete oder Haushaltskonto"
            value={newTransfer}
            onChange={(e) => setNewTransfer(e.target.value)}
          />
          <button
            type="button"
            className="primary"
            disabled={!newTransfer.trim()}
            onClick={async () => setTransferId(await onAddTransfer(newTransfer.trim()))}
          >
            +
          </button>
        </div>
      )}

      <label className="field-label">Symbol</label>
      <div className="chips">
        {FIXED_ICONS.map((i) => (
          <button type="button" key={i} className={i === shownIcon ? 'chip active icon-chip' : 'chip icon-chip'} onClick={() => setIcon(i)}>
            {i}
          </button>
        ))}
      </div>

      {initial ? (
        <>
          <SaveStatus state={saveState} invalid={draft ? undefined : 'Noch nicht gespeichert – bitte Angaben vervollständigen'} />
          <button className="primary">Fertig</button>
        </>
      ) : (
        <div className="form-actions">
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button className="primary" disabled={busy || !draft}>
            Anlegen
          </button>
        </div>
      )}
      {onDelete &&
        (sure ? (
          <button type="button" className="danger-btn" onClick={onDelete}>
            Wirklich löschen?
          </button>
        ) : (
          <button type="button" className="link danger-text small" onClick={() => setSure(true)}>
            Posten löschen
          </button>
        ))}
    </form>
  )
}

function FixedSettingsForm({
  members,
  me,
  nameOf,
  settings,
  rentKey,
  items,
  onSave,
  onRound,
  onRemoveTransfer,
  onClose,
}: {
  members: string[]
  me: string
  nameOf: (uid: string) => string
  settings: FixedSettings
  rentKey: Record<string, number> | null
  items: FixedItem[]
  onSave: (key: Record<string, number>, keyFrom: KeyFrom, salaries: Record<string, number>, transfers: Transfer[]) => Promise<void>
  onRound: (on: boolean) => Promise<void>
  onRemoveTransfer: (id: string) => Promise<void>
  onClose: () => void
}) {
  const [round, setRound] = useState(!!settings.roundEuros)
  const [key, setKey] = useState<Record<string, string>>(() => {
    const k = effectiveKey(members, settings.key)
    return Object.fromEntries(members.map((m) => [m, String(Math.round(k[m] * 10) / 10).replace('.', ',')]))
  })
  const [transfers, setTransfers] = useState<Transfer[]>(settings.transfers ?? [])
  const [keyFrom, setKeyFrom] = useState<KeyFrom>(settings.keyFrom ?? 'rent')
  const useRent = keyFrom === 'rent' && !!rentKey
  const [salaryText, setSalaryText] = useState<Record<string, string>>(() =>
    Object.fromEntries(members.map((m) => [m, settings.salaries?.[m] ? formatSalary(settings.salaries[m]) : ''])),
  )
  const salaries = Object.fromEntries(
    members.flatMap((m) => {
      const v = parseSalary(salaryText[m] ?? '')
      return v === null ? [] : [[m, v]]
    }),
  ) as Record<string, number>
  const fromSalary = salaryKey(members, salaries)
  const useSalary = keyFrom === 'salary'
  const [newName, setNewName] = useState('')

  const keyNums = Object.fromEntries(members.map((m) => [m, Number((key[m] ?? '').replace(',', '.'))]))
  const keySum = Object.values(keyNums).reduce((a, b) => a + (Number.isNaN(b) ? 0 : b), 0)
  const keyOk = Math.abs(keySum - 100) < 0.01 && Object.values(keyNums).every((v) => v >= 0)
  const transfersOk = transfers.every((t) => t.name.trim())

  const { state } = useAutoSave(
    (useSalary ? !!fromSalary : keyOk || useRent) && transfersOk
      ? {
          key: keyOk && !useSalary ? keyNums : (settings.key ?? {}),
          keyFrom,
          salaries: useSalary ? salaries : (settings.salaries ?? {}),
          transfers: transfers.map((t) => ({ ...t, name: t.name.trim(), to: t.to?.trim() ?? '' })) }
      : null,
    (v) => onSave(v.key, v.keyFrom, v.salaries, v.transfers),
  )

  return (
    <form
      className="card stack costs-form"
      onSubmit={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <h2>Teilungsschlüssel</h2>
      <p className="muted small">
        Gilt für alle Posten mit „Schlüssel“. Standard ist die Aufteilung der Miete; alternativ nach euren Gehältern
        oder eigene Prozente. Einzelne Posten können trotzdem halbe-halbe oder eigene Prozente haben.
      </p>
      <div className="segmented">
        <button type="button" className={keyFrom === 'rent' ? 'active' : ''} onClick={() => setKeyFrom('rent')}>
          Wie Miete{rentKey ? ` (${formatPercents(rentKey, members).replace(/ /g, '')})` : ''}
        </button>
        <button type="button" className={keyFrom === 'salary' ? 'active' : ''} onClick={() => setKeyFrom('salary')}>
          Nach Gehalt
        </button>
        <button type="button" className={keyFrom === 'own' ? 'active' : ''} onClick={() => setKeyFrom('own')}>
          Eigener
        </button>
      </div>
      {keyFrom === 'rent' && !rentKey && (
        <p className="muted small">
          Noch kein Posten „Miete“ mit eigener Aufteilung angelegt – bis dahin gilt der Schlüssel unten.
        </p>
      )}
      {useSalary && (
        <div className="stack split-list">
          <p className="muted small">Netto-Gehalt pro Monat – der Schlüssel wird daraus auf volle Prozent gerundet.</p>
          {members.map((m) => (
            <div key={m} className="split-row">
              <span className="split-name">{m === me ? 'Ich' : nameOf(m)}</span>
              <input
                className="split-input salary-input"
                inputMode="decimal"
                placeholder="0"
                value={salaryText[m] ?? ''}
                onChange={(e) => setSalaryText({ ...salaryText, [m]: e.target.value })}
              />
              <span className="muted">€</span>
              <span className="salary-percent">{fromSalary ? `${fromSalary[m]} %` : ''}</span>
            </div>
          ))}
          {!fromSalary && <p className="error small">Bitte für alle ein Gehalt über 0 € eintragen.</p>}
        </div>
      )}
      {!useRent && !useSalary && (
      <div className="stack split-list">
        {members.map((m) => (
          <div key={m} className="split-row">
            <span className="split-name">{m === me ? 'Ich' : nameOf(m)}</span>
            <input
              className="split-input"
              inputMode="decimal"
              value={key[m] ?? ''}
              onChange={(e) => {
                const next = { ...key, [m]: e.target.value }
                if (members.length === 2) {
                  const other = members.find((x) => x !== m)!
                  const v = Number(e.target.value.replace(',', '.'))
                  if (!Number.isNaN(v) && v >= 0 && v <= 100) next[other] = String(Math.round((100 - v) * 10) / 10).replace('.', ',')
                }
                setKey(next)
              }}
            />
            <span className="muted">%</span>
          </div>
        ))}
        {!keyOk && <p className="error small">Zusammen {keySum} % statt 100 %.</p>}
      </div>
      )}

      <label className="split-row">
        <input
          type="checkbox"
          checked={round}
          onChange={(e) => {
            setRound(e.target.checked)
            void onRound(e.target.checked)
          }}
        />
        <span className="split-name">Beträge auf volle Euro runden (eher ein paar Cent mehr als zu wenig)</span>
      </label>

      <h2>Überweisungen</h2>
      <p className="muted small">
        Getrennte Überweisungen, z. B. die Miete direkt an den Vermieter und der Rest aufs Haushaltskonto. Jeder Posten
        wird einer Überweisung zugeordnet.
      </p>
      {transfers.map((t, i) => {
        const used = items.filter((x) => x.transferId === t.id).length
        return (
          <div key={t.id} className="stack transfer-edit">
            <div className="split-row">
              <input
                placeholder="Name"
                value={t.name}
                onChange={(e) => setTransfers(transfers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label="Überweisung entfernen"
                onClick={async () => {
                  setTransfers(transfers.filter((x) => x.id !== t.id))
                  if (used) await onRemoveTransfer(t.id)
                }}
              >
                ✕
              </button>
            </div>
            <input
              placeholder="An wen? (optional, z. B. Vermieter)"
              value={t.to ?? ''}
              onChange={(e) => setTransfers(transfers.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))}
            />
            {used > 0 && <p className="muted small">{used} Posten zugeordnet – beim Entfernen werden sie „ohne Überweisung“.</p>}
          </div>
        )
      })}
      <div className="add-row inline">
        <input placeholder="Neue Überweisung, z. B. Miete" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button
          type="button"
          className="primary"
          disabled={!newName.trim()}
          onClick={() => {
            setTransfers([...transfers, { id: crypto.randomUUID().slice(0, 8), name: newName.trim() }])
            setNewName('')
          }}
        >
          +
        </button>
      </div>

      <SaveStatus state={state} invalid={(useSalary ? fromSalary : keyOk || useRent) ? (transfersOk ? undefined : 'Jede Überweisung braucht einen Namen') : useSalary ? 'Gehälter fehlen' : 'Schlüssel muss 100 % ergeben'} />
      <button className="primary">Fertig</button>
    </form>
  )
}

/** Gehalt als Text: erlaubt „3.200“, „3200,50“ oder „3200 €“ */
function parseSalary(raw: string): number | null {
  const t = raw.trim().replace(/\s|€/g, '')
  return parseAmount(/^\d{1,3}(\.\d{3})+(,\d{0,2})?$/.test(t) ? t.replace(/\./g, '') : t)
}

const formatSalary = (cents: number) =>
  (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })
