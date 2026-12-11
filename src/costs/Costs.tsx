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
} from 'firebase/firestore'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { db } from '../firebase'
import { useSession } from '../session'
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

type View = { type: 'list' } | { type: 'group-edit' } | { type: 'new' } | { type: 'edit'; expense: Expense } | { type: 'settle'; transfer: Transfer }

const monthLabel = (date: string) =>
  new Date(`${date.slice(0, 7)}-01T12:00:00`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })

export default function Costs() {
  const { household, user, profile } = useSession()
  const hid = household!.id
  const me = user!.uid
  const members = household!.members
  const storedNames = (household as { memberNames?: Record<string, string> }).memberNames
  const memberNames = useMemo(() => storedNames ?? {}, [storedNames])
  const [allExpenses, setExpenses] = useState<Expense[]>([])
  const [storedGroups, setGroups] = useState<ExpenseGroup[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [view, setView] = useState<View>({ type: 'list' })

  // Eigenen Namen im Haushalt hinterlegen, damit der Partner ihn sieht
  const myName = profile?.displayName
  const storedName = memberNames[me]
  useEffect(() => {
    if (myName && myName !== storedName) {
      updateDoc(doc(db, 'households', hid), { [`memberNames.${me}`]: myName }).catch(() => {})
    }
  }, [hid, me, myName, storedName])

  const nameOf = useCallback(
    (uid: string) => {
      const n = memberNames[uid]
      if (!n) return uid === me ? 'Ich' : 'Partner'
      return n.includes('@') ? n.split('@')[0] : n
    },
    [memberNames, me],
  )

  useEffect(
    () =>
      onSnapshot(query(collection(db, 'households', hid, 'expenses'), orderBy('date', 'desc')), (snap) =>
        setExpenses(
          snap.docs.map((d) => {
            const data = d.data()
            return { id: d.id, ...data, _created: data.createdAt?.toMillis?.() ?? Date.now() } as Expense & {
              _created: number
            }
          }).sort((a, b) => (a.date === b.date ? b._created - a._created : 0)),
        ),
      ),
    [hid],
  )

  useEffect(
    () =>
      onSnapshot(query(collection(db, 'households', hid, 'expenseGroups'), orderBy('createdAt')), (snap) =>
        setGroups(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ExpenseGroup)),
      ),
    [hid],
  )
  const groups = useMemo(() => [GENERAL_GROUP, ...storedGroups], [storedGroups])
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

  async function saveExpense(draft: ExpenseDraft, id?: string) {
    if (id) await updateDoc(doc(col, id), { ...draft, updatedAt: serverTimestamp() })
    else await addDoc(col, { ...draft, groupId: group?.id ?? GENERAL_GROUP.id, createdAt: serverTimestamp() })
    setView({ type: 'list' })
  }

  async function remove(id: string) {
    await deleteDoc(doc(col, id))
    setView({ type: 'list' })
  }

  if (members.length < 2) {
    return (
      <p className="muted placeholder">
        Die Kostenteilung funktioniert, sobald dein Partner dem Haushalt beigetreten ist. Den Einladungscode findest
        du unter „Haushalt“.
      </p>
    )
  }

  if (!group) {
    return (
      <GroupsOverview
        groups={groups}
        expenses={allExpenses}
        members={members}
        me={me}
        nameOf={nameOf}
        onOpen={(id) => {
          setSelected(id)
          setView({ type: 'list' })
        }}
        onCreate={async (name, icon) => {
          const ref = await addDoc(collection(db, 'households', hid, 'expenseGroups'), {
            name,
            icon,
            createdAt: serverTimestamp(),
          })
          setSelected(ref.id)
          setView({ type: 'list' })
        }}
      />
    )
  }

  if (view.type === 'group-edit') {
    return (
      <GroupForm
        initial={group}
        canDelete={group.id !== GENERAL_GROUP.id && expenses.length === 0}
        onCancel={() => setView({ type: 'list' })}
        onSave={async (name, icon) => {
          if (group.id !== GENERAL_GROUP.id)
            await updateDoc(doc(db, 'households', hid, 'expenseGroups', group.id), { name, icon })
          setView({ type: 'list' })
        }}
        onDelete={async () => {
          await deleteDoc(doc(db, 'households', hid, 'expenseGroups', group.id))
          setSelected(null)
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
          {group.icon} {group.name}
        </h2>
        {group.id !== GENERAL_GROUP.id && (
          <button className="icon-btn" aria-label="Gruppe bearbeiten" onClick={() => setView({ type: 'group-edit' })}>
            ⋯
          </button>
        )}
      </div>
      <section className="card stack balance-card">
        {transfers.length === 0 ? (
          <p className="balance-text">Alles ausgeglichen 🎉</p>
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
                    <span className="exp-icon">🤝</span>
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
                  <span className="exp-icon">{categoryOf(e.category).icon}</span>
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
