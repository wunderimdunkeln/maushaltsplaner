import { useState, type FormEvent } from 'react'
import { GROUP_ICONS, type ExpenseGroup } from './money'

type Props = {
  initial?: ExpenseGroup
  isDefault?: boolean
  /** Anzahl Einträge in der Gruppe (zum Löschen müssen sie verschoben werden) */
  entryCount?: number
  /** Gruppen, in die die Einträge beim Löschen verschoben werden können */
  moveTargets?: ExpenseGroup[]
  onSave: (name: string, icon: string, makeDefault: boolean) => Promise<void>
  onDelete?: (moveTo: string | null) => Promise<void>
  onCancel: () => void
}

export default function GroupForm({
  initial,
  isDefault = false,
  entryCount = 0,
  moveTargets = [],
  onSave,
  onDelete,
  onCancel,
}: Props) {
  const [name, setName] = useState(initial?.name ?? '')
  const [icon, setIcon] = useState(initial?.icon ?? GROUP_ICONS[1])
  const [makeDefault, setMakeDefault] = useState(isDefault)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [moveTo, setMoveTo] = useState(moveTargets[0]?.id ?? '')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSave(name.trim(), icon, makeDefault)
    } finally {
      setBusy(false)
    }
  }

  const needsMove = entryCount > 0
  const canDelete = !needsMove || moveTargets.length > 0

  return (
    <form className="card stack costs-form" onSubmit={submit}>
      <h2>{initial ? 'Gruppe bearbeiten' : 'Neue Gruppe'}</h2>
      <input
        placeholder="Name (z. B. Urlaub Italien, Wohnung)"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoFocus={!initial}
      />
      <div className="chips">
        {GROUP_ICONS.map((i) => (
          <button
            type="button"
            key={i}
            className={i === icon ? 'chip active icon-chip' : 'chip icon-chip'}
            onClick={() => setIcon(i)}
          >
            {i}
          </button>
        ))}
      </div>
      <label className="split-row">
        <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} />
        <span className="split-name">Standardgruppe (öffnet sich direkt im Kosten-Tab)</span>
      </label>
      <div className="form-actions">
        <button type="button" onClick={onCancel}>
          Abbrechen
        </button>
        <button className="primary" disabled={busy || !name.trim()}>
          {initial ? 'Speichern' : 'Anlegen'}
        </button>
      </div>
      {onDelete &&
        (!canDelete ? (
          <p className="muted small">Das ist die einzige Gruppe mit Einträgen. Lege zuerst eine andere Gruppe an.</p>
        ) : sure ? (
          <div className="stack delete-box">
            {needsMove && (
              <>
                <label className="field-label">
                  Die {entryCount} {entryCount === 1 ? 'Eintrag' : 'Einträge'} verschieben nach
                </label>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                  {moveTargets.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.icon} {g.name}
                    </option>
                  ))}
                </select>
              </>
            )}
            <button
              type="button"
              className="danger-btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await onDelete(needsMove ? moveTo : null)
                } finally {
                  setBusy(false)
                }
              }}
            >
              {needsMove ? 'Verschieben und Gruppe löschen' : 'Wirklich löschen?'}
            </button>
          </div>
        ) : (
          <button type="button" className="link danger-text small" onClick={() => setSure(true)}>
            Gruppe löschen
          </button>
        ))}
    </form>
  )
}
