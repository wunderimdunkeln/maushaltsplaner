import Icon from '../components/Icon'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { db } from '../firebase'
import { useMembers } from '../members'
import { useSession } from '../session'
import { ESTIMATE, millis } from '../sorting'
import './costs.css'
import ExpenseForm, { type ExpenseDraft } from './ExpenseForm'
import {
  amountToInput,
  balances,
  categoryOf,
  formatEuro,
  parseAmount,
  settleUp,
  today,
  GENERAL_GROUP,
  groupIdOf,
  type Expense,
  type ExpenseGroup,
  type Transfer,
} from './money'
import GroupForm from './GroupForm'
import GroupsOverview from './GroupsOverview'
import FixedCosts from './FixedCosts'
import { noteCost } from './notify'
import { useScreenScroll } from './useScreenScroll'
import { useBack } from '../backButton'

type CostsSettings = {
  order?: string[]
  defaultGroup?: string | null
  general?: { name?: string; icon?: string; hidden?: boolean }
}

type View = { type: 'list' } | { type: 'group-edit' } | { type: 'new' } | { type: 'edit'; expense: Expense } | { type: 'settle'; transfer: Transfer }

const monthLabel = (date: string) =>
  new Date(`${date.slice(0, 7)}-01T12:00:00`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })

export default function Costs() {
  const { hid, me, members, nameOf } = useMembers()
  const [allExpenses, setExpenses] = useState<Expense[]>([])
  const [storedGroups, setGroups] = useState<ExpenseGroup[] | null>(null)
  const { household } = useSession()
  const settings = (household as { costs?: CostsSettings } | null)?.costs ?? {}
  const householdRef = doc(db, 'households', hid)
  const [selected, setSelected] = useState<string | null>(null)
  const [view, setView] = useState<View>({ type: 'list' })
  const [section, setSection] = useState<'groups' | 'fixed'>('groups')
  // Zurück-Taste: erst Formular schließen, dann aus der Gruppe zur Übersicht
  useBack(selected !== null, () => (view.type !== 'list' ? setView({ type: 'list' }) : setSelected(null)))
  // Gruppenliste merkt sich ihre Position (zurück aus einer Ausgabe), alles andere startet oben
  const screenKey = selected === null ? `overview:${section}` : `${selected}:${view.type}`
  useScreenScroll(screenKey, selected !== null && view.type === 'list' ? `list:${selected}` : undefined)

  useEffect(
    () =>
      onSnapshot(collection(db, 'households', hid, 'expenses'), (snap) =>
        setExpenses(
          snap.docs
            .map((d) => {
              const data = d.data(ESTIMATE)
              return { id: d.id, ...data, _created: millis(data.createdAt) } as Expense & { _created: number }
            })
            // Neueste zuerst: nach Datum, am selben Tag nach Erfassungszeit
            .sort((a, b) => (a.date === b.date ? b._created - a._created : a.date < b.date ? 1 : -1)),
        ),
      ),
    [hid],
  )

  useEffect(
    () =>
      onSnapshot(collection(db, 'households', hid, 'expenseGroups'), (snap) =>
        setGroups(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data(ESTIMATE) }) as ExpenseGroup & { createdAt?: unknown })
            .sort((a, b) => millis(a.createdAt) - millis(b.createdAt)),
        ),
      ),
    [hid],
  )
  const generalName = settings.general?.name
  const generalIcon = settings.general?.icon
  const generalHidden = settings.general?.hidden ?? false
  const order = settings.order
  const hasUngrouped = allExpenses.some((e) => groupIdOf(e) === GENERAL_GROUP.id)
  const groups = useMemo(() => {
    const general = { ...GENERAL_GROUP, name: generalName || GENERAL_GROUP.name, icon: generalIcon || GENERAL_GROUP.icon }
    // „Allgemein“ bleibt sichtbar, solange noch Einträge ohne Gruppe existieren
    const list = [...(generalHidden && !hasUngrouped ? [] : [general]), ...(storedGroups ?? [])]
    const pos = (id: string) => {
      const i = order?.indexOf(id) ?? -1
      return i < 0 ? Number.MAX_SAFE_INTEGER : i
    }
    return list.map((g, i) => ({ g, i })).sort((a, b) => pos(a.g.id) - pos(b.g.id) || a.i - b.i).map((x) => x.g)
  }, [storedGroups, generalName, generalIcon, generalHidden, hasUngrouped, order])

  // Der Tab startet immer in der Übersicht; die Standardgruppe bekommt dort einen Schnell-Knopf für neue Ausgaben
  const defaultGroup = settings.defaultGroup
  const group = groups.find((g) => g.id === selected)
  const expenses = useMemo(
    () => (group ? allExpenses.filter((e) => groupIdOf(e) === group.id) : []),
    [allExpenses, group],
  )

  const net = useMemo(() => balances(expenses, members), [expenses, members])
  const transfers = useMemo(() => settleUp(net), [net])

  const months = useMemo(() => {
    const groups: { month: string; items: Expense[]; total: number }[] = []
    for (const e of expenses) {
      const month = e.date.slice(0, 7)
      let g = groups.find((x) => x.month === month)
      if (!g) groups.push((g = { month, items: [], total: 0 }))
      g.items.push(e)
      if (e.kind === 'expense') g.total += e.amount
    }
    return groups
  }, [expenses])

  const col = collection(db, 'households', hid, 'expenses')

  const partnerShare = (shares: Record<string, number>) =>
    members.filter((m) => m !== me).reduce((sum, m) => sum + (shares[m] ?? 0), 0)

  function notify(e: Pick<Expense, 'kind' | 'title' | 'amount' | 'paidBy' | 'shares'>, type: 'added' | 'edited' | 'deleted') {
    const groupName = group?.name ?? ''
    if (e.kind === 'settlement') {
      if (type === 'added') noteCost(hid, { type: 'settled', amount: e.amount, fromSender: e.paidBy === me, group: groupName })
      return
    }
    noteCost(hid, { type, title: e.title, amount: e.amount, share: partnerShare(e.shares), group: groupName })
  }

  const changedVs = (before: Expense | undefined, draft: ExpenseDraft) =>
    !before ||
    before.amount !== draft.amount ||
    before.title !== draft.title ||
    before.paidBy !== draft.paidBy ||
    JSON.stringify(before.shares) !== JSON.stringify(draft.shares)

  // Beim Bearbeiten wird automatisch gespeichert; Benachrichtigung erst beim Schließen, einmal
  const edited = useRef<{ before: Expense; draft: ExpenseDraft } | null>(null)
  useEffect(() => {
    if (view.type === 'edit') return
    const e = edited.current
    edited.current = null
    if (e && changedVs(e.before, e.draft)) notify(e.draft, 'edited')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.type])

  const deleted = useRef<string | null>(null)
  async function autoSaveExpense(draft: ExpenseDraft, before: Expense) {
    if (deleted.current === before.id) return
    edited.current = { before: edited.current?.before ?? before, draft }
    await updateDoc(doc(col, before.id), { ...draft, updatedAt: serverTimestamp() })
  }

  async function saveExpense(draft: ExpenseDraft, id?: string) {
    if (id) {
      if (changedVs(allExpenses.find((e) => e.id === id), draft)) notify(draft, 'edited')
    } else notify(draft, 'added')
    if (id) await updateDoc(doc(col, id), { ...draft, updatedAt: serverTimestamp() })
    else await addDoc(col, { ...draft, groupId: group?.id ?? GENERAL_GROUP.id, createdAt: serverTimestamp() })
    setView({ type: 'list' })
  }

  async function remove(id: string) {
    const before = allExpenses.find((e) => e.id === id)
    if (before && before.kind === 'expense') notify(before, 'deleted')
    deleted.current = id
    edited.current = null
    await deleteDoc(doc(col, id))
    setView({ type: 'list' })
  }

  if (members.length < 2) {
    return (
      <p className="muted placeholder">
        Die Kostenteilung funktioniert, sobald die zweite Person dem Haushalt beigetreten ist. Den Einladungscode findest
        du unter „Haushalt“.
      </p>
    )
  }

  if (!group) {
    const switcher = (
      <div className="segmented costs-sections">
        <button className={section === 'groups' ? 'active' : ''} onClick={() => setSection('groups')}>
          Ausgaben
        </button>
        <button className={section === 'fixed' ? 'active' : ''} onClick={() => setSection('fixed')}>
          Fixkosten
        </button>
      </div>
    )
    if (section === 'fixed')
      return (
        <div className="stack">
          {switcher}
          <FixedCosts />
        </div>
      )
    return (
      <div className="stack">
      {switcher}
      <GroupsOverview
        hid={hid}
        groups={groups}
        defaultGroup={defaultGroup}
        onReorder={(ids) => updateDoc(householdRef, { 'costs.order': ids })}
        expenses={allExpenses}
        members={members}
        me={me}
        nameOf={nameOf}
        onOpen={(id) => {
          setSelected(id)
          setView({ type: 'list' })
        }}
        onAddExpense={(id) => {
          setSelected(id)
          setView({ type: 'new' })
        }}
        onCreate={async (name, icon, makeDefault) => {
          const ref = await addDoc(collection(db, 'households', hid, 'expenseGroups'), {
            name,
            icon,
            createdAt: serverTimestamp(),
          })
          if (makeDefault) await updateDoc(householdRef, { 'costs.defaultGroup': ref.id })
          setSelected(ref.id)
          setView({ type: 'list' })
        }}
      />
      </div>
    )
  }

  if (view.type === 'group-edit') {
    return (
      <GroupForm
        initial={group}
        isDefault={defaultGroup === group.id}
        entryCount={expenses.length}
        moveTargets={groups.filter((g) => g.id !== group.id)}
        onCancel={() => setView({ type: 'list' })}
        onSave={async () => setView({ type: 'list' })}
        onAutoSave={async (name, icon, makeDefault) => {
          if (group.id === GENERAL_GROUP.id) await updateDoc(householdRef, { 'costs.general.name': name, 'costs.general.icon': icon })
          else await updateDoc(doc(db, 'households', hid, 'expenseGroups', group.id), { name, icon })
          if (makeDefault !== (defaultGroup === group.id))
            await updateDoc(householdRef, { 'costs.defaultGroup': makeDefault ? group.id : null })
        }}
        onDelete={async (moveTo) => {
          if (moveTo) {
            for (let i = 0; i < expenses.length; i += 400) {
              const b = writeBatch(db)
              for (const e of expenses.slice(i, i + 400)) b.update(doc(col, e.id), { groupId: moveTo })
              await b.commit()
            }
          }
          if (group.id === GENERAL_GROUP.id) await updateDoc(householdRef, { 'costs.general.hidden': true })
          else await deleteDoc(doc(db, 'households', hid, 'expenseGroups', group.id))
          if (defaultGroup === group.id) await updateDoc(householdRef, { 'costs.defaultGroup': null })
          setSelected(moveTo)
          setView({ type: 'list' })
        }}
      />
    )
  }

  if (view.type === 'new' || view.type === 'edit') {
    const initial = view.type === 'edit' ? view.expense : undefined
    return (
      <ExpenseForm
        members={members}
        me={me}
        nameOf={nameOf}
        initial={initial}
        onSave={(d) => saveExpense(d, initial?.id)}
        onAutoSave={initial ? (d) => autoSaveExpense(d, initial) : undefined}
        onDelete={initial ? () => remove(initial.id) : undefined}
        onCancel={() => setView({ type: 'list' })}
      />
    )
  }

  if (view.type === 'settle') {
    return (
      <SettleForm
        transfer={view.transfer}
        nameOf={nameOf}
        me={me}
        onCancel={() => setView({ type: 'list' })}
        onSave={(amount, date) =>
          saveExpense({
            kind: 'settlement',
            title: 'Ausgleich',
            amount,
            paidBy: view.transfer.from,
            shares: { [view.transfer.to]: amount },
            date,
            createdBy: me,
          })
        }
      />
    )
  }

  const who = (uid: string) => (uid === me ? 'Du' : nameOf(uid))

  return (
    <div className="stack">
      <div className="group-nav">
        <button className="link" onClick={() => setSelected(null)}>
          ‹ Alle Gruppen
        </button>
        <h2 className="group-nav-title">
          <Icon e={group.icon} /> {group.name}
        </h2>
        <button className="icon-btn" aria-label="Gruppe bearbeiten" onClick={() => setView({ type: 'group-edit' })}>
          ⋯
        </button>
      </div>
      <section className="card stack balance-card">
        {transfers.length === 0 ? (
          <p className="balance-text">Alles ausgeglichen <Icon e="🎉" /></p>
        ) : (
          transfers.map((t) => (
            <div key={`${t.from}-${t.to}`} className="stack">
              <p className="balance-text">
                {t.from === me ? (
                  <>
                    Du schuldest {nameOf(t.to)} <strong className="owe">{formatEuro(t.amount)}</strong>
                  </>
                ) : t.to === me ? (
                  <>
                    {nameOf(t.from)} schuldet dir <strong className="get">{formatEuro(t.amount)}</strong>
                  </>
                ) : (
                  <>
                    {nameOf(t.from)} schuldet {nameOf(t.to)} <strong>{formatEuro(t.amount)}</strong>
                  </>
                )}
              </p>
              <button onClick={() => setView({ type: 'settle', transfer: t })}>Ausgleichen</button>
            </div>
          ))
        )}
      </section>

      <button className="primary" onClick={() => setView({ type: 'new' })}>
        + Ausgabe hinzufügen
      </button>

      {expenses.length === 0 && <p className="muted placeholder">Noch keine Ausgaben in dieser Gruppe.</p>}

      {months.map((g) => (
        <section key={g.month}>
          <div className="group-head">
            <h3 className="group-title">{monthLabel(g.month)}</h3>
            <span className="group-title">{formatEuro(g.total)} ausgegeben</span>
          </div>
          <ul className="list card">
            {g.items.map((e) => {
              if (e.kind === 'settlement') {
                const to = Object.keys(e.shares)[0]
                return (
                  <li key={e.id} className="item expense settlement">
                    <span className="exp-icon"><Icon e="🤝" /></span>
                    <span className="exp-main">
                      <span>
                        {who(e.paidBy)} {e.paidBy === me ? 'hast' : 'hat'} {to === me ? 'dir' : nameOf(to)}{' '}
                        {formatEuro(e.amount)} gezahlt
                      </span>
                      <span className="muted small">{dayLabel(e.date)}</span>
                    </span>
                    <SettlementDelete onDelete={() => remove(e.id)} />
                  </li>
                )
              }
              const myShare = e.shares[me] ?? 0
              const mine = e.paidBy === me ? e.amount - myShare : -myShare
              return (
                <li key={e.id} className="item expense" onClick={() => setView({ type: 'edit', expense: e })}>
                  <span className="exp-icon"><Icon e={categoryOf(e.category).icon} /></span>
                  <span className="exp-main">
                    <span>{e.title}</span>
                    <span className="muted small">
                      {dayLabel(e.date)} · {who(e.paidBy)} {e.paidBy === me ? 'hast' : 'hat'} {formatEuro(e.amount)}{' '}
                      bezahlt
                    </span>
                  </span>
                  <span className={`exp-delta small ${mine > 0 ? 'get' : mine < 0 ? 'owe' : 'muted'}`}>
                    {mine > 0 ? (
                      <>
                        du bekommst
                        <br />
                        {formatEuro(mine)}
                      </>
                    ) : mine < 0 ? (
                      <>
                        du schuldest
                        <br />
                        {formatEuro(-mine)}
                      </>
                    ) : (
                      'nicht beteiligt'
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

function SettlementDelete({ onDelete }: { onDelete: () => void }) {
  const [sure, setSure] = useState(false)
  return (
    <button
      className={sure ? 'chip danger' : 'icon-btn'}
      aria-label="Ausgleich löschen"
      onClick={(ev) => {
        ev.stopPropagation()
        if (sure) onDelete()
        else setSure(true)
      }}
    >
      {sure ? 'Löschen?' : '✕'}
    </button>
  )
}

function SettleForm({
  transfer,
  nameOf,
  me,
  onSave,
  onCancel,
}: {
  transfer: Transfer
  nameOf: (uid: string) => string
  me: string
  onSave: (amount: number, date: string) => Promise<void>
  onCancel: () => void
}) {
  const [text, setText] = useState(amountToInput(transfer.amount))
  const [busy, setBusy] = useState(false)
  const amount = parseAmount(text)
  const from = transfer.from === me ? 'Du zahlst' : `${nameOf(transfer.from)} zahlt`
  const to = transfer.to === me ? 'dir' : nameOf(transfer.to)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!amount) return
    setBusy(true)
    try {
      await onSave(amount, today())
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack costs-form" onSubmit={submit}>
      <h2>Ausgleichen</h2>
      <p className="muted">
        {from} {to} diesen Betrag (z. B. per Überweisung oder bar). Danach wird er hier verrechnet.
      </p>
      <div className="amount-row">
        <input className="amount-input" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
        <span className="amount-euro">€</span>
      </div>
      {amount !== null && amount !== transfer.amount && (
        <p className="muted small">Teilbetrag: Danach bleiben {formatEuro(Math.max(0, transfer.amount - amount))} offen.</p>
      )}
      <div className="form-actions">
        <button type="button" onClick={onCancel}>
          Abbrechen
        </button>
        <button className="primary" disabled={busy || !amount}>
          Als bezahlt eintragen
        </button>
      </div>
    </form>
  )
}
