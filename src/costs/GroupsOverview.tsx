import Icon from '../components/Icon'
import { useMemo, useState } from 'react'
import GroupForm from './GroupForm'
import SplitwiseImport from './SplitwiseImport'
import { useScreenScroll } from './useScreenScroll'
import { balances, formatEuro, groupIdOf, settleUp, type Expense, type ExpenseGroup } from './money'

type Props = {
  hid: string
  groups: ExpenseGroup[]
  defaultGroup?: string | null
  onReorder: (ids: string[]) => Promise<void>
  expenses: Expense[]
  members: string[]
  me: string
  nameOf: (uid: string) => string
  onOpen: (id: string) => void
  onCreate: (name: string, icon: string, makeDefault: boolean) => Promise<void>
  onAddExpense: (groupId: string) => void
}

export default function GroupsOverview({ hid, groups, defaultGroup, onReorder, expenses, members, me, nameOf, onOpen, onCreate, onAddExpense }: Props) {
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [sorting, setSorting] = useState(false)
  useScreenScroll(importing ? 'import' : creating ? 'create' : 'overview')

  function move(index: number, delta: number) {
    const ids = groups.map((g) => g.id)
    const j = index + delta
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    onReorder(ids).catch(() => {})
  }

  const total = useMemo(() => settleUp(balances(expenses, members)), [expenses, members])
  const perGroup = useMemo(
    () =>
      groups.map((g) => {
        const items = expenses.filter((e) => groupIdOf(e) === g.id)
        const net = balances(items, members)
        const spent = items.filter((e) => e.kind === 'expense').reduce((a, e) => a + e.amount, 0)
        return { group: g, count: items.filter((e) => e.kind === 'expense').length, mine: net[me] ?? 0, spent }
      }),
    [groups, expenses, members, me],
  )

  if (importing)
    return (
      <SplitwiseImport
        hid={hid}
        me={me}
        members={members}
        nameOf={nameOf}
        groups={groups}
        existing={expenses}
        onDone={(id) => {
          setImporting(false)
          onOpen(id)
        }}
        onCancel={() => setImporting(false)}
      />
    )
  const standard = groups.find((g) => g.id === defaultGroup)
  if (creating) return <GroupForm onSave={onCreate} onCancel={() => setCreating(false)} />

  return (
    <div className="stack">
      <section className="card stack balance-card">
        <p className="muted small">Über alle Gruppen</p>
        {total.length === 0 ? (
          <p className="balance-text">Alles ausgeglichen <Icon e="🎉" /></p>
        ) : (
          total.map((t) => (
            <p key={`${t.from}-${t.to}`} className="balance-text">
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
          ))
        )}
      </section>
      {standard && (
        <button className="primary" onClick={() => onAddExpense(standard.id)}>
          + Ausgabe in <Icon e={standard.icon} /> {standard.name}
        </button>
      )}

      <ul className="list card">
        {perGroup.map(({ group, count, mine, spent }, index) => (
          <li key={group.id} className="item expense" onClick={() => !sorting && onOpen(group.id)}>
            <span className="exp-icon"><Icon e={group.icon} /></span>
            <span className="exp-main">
              <span>
                {group.name}
                {defaultGroup === group.id && <span className="muted small"> · <Icon e="⭐" /> Standard</span>}
              </span>
              <span className="muted small">
                {count === 0 ? 'Noch keine Ausgaben' : `${count} ${count === 1 ? 'Ausgabe' : 'Ausgaben'} · ${formatEuro(spent)}`}
              </span>
            </span>
            {sorting ? (
              <span className="sort-btns">
                <button className="icon-btn" aria-label="Nach oben" disabled={index === 0} onClick={() => move(index, -1)}>
                  ▲
                </button>
                <button
                  className="icon-btn"
                  aria-label="Nach unten"
                  disabled={index === perGroup.length - 1}
                  onClick={() => move(index, 1)}
                >
                  ▼
                </button>
              </span>
            ) : (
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
                'ausgeglichen'
              )}
            </span>
            )}
          </li>
        ))}
      </ul>

      {perGroup.length > 1 && (
        <button className="link small" onClick={() => setSorting(!sorting)}>
          {sorting ? '✓ Fertig' : '↕ Reihenfolge ändern'}
        </button>
      )}
      {!sorting && <button onClick={() => setCreating(true)}>+ Neue Gruppe</button>}
      <button className="link small" onClick={() => setImporting(true)}>
        <Icon e="📥" /> Aus Splitwise importieren
      </button>
    </div>
  )
}
