import { useState, type FormEvent } from 'react'
import { GROUP_ICONS, type ExpenseGroup } from './money'

type Props = {
  initial?: ExpenseGroup
  canDelete?: boolean
  onSave: (name: string, icon: string) => Promise<void>
  onDelete?: () => Promise<void>
  onCancel: () => void
}

export default function GroupForm({ initial, canDelete, onSave, onDelete, onCancel }: Props) {
  const [name, setName] = useState(initial?.name ?? '')
  const [icon, setIcon] = useState(initial?.icon ?? GROUP_ICONS[1])
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSave(name.trim(), icon)
    } finally {
      setBusy(false)
    }
  }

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
          <button type="button" key={i} className={i === icon ? 'chip active icon-chip' : 'chip icon-chip'} onClick={() => setIcon(i)}>
            {i}
          </button>
        ))}
      </div>
      <div className="form-actions">
        <button type="button" onClick={onCancel}>
          Abbrechen
        </button>
        <button className="primary" disabled={busy || !name.trim()}>
          {initial ? 'Speichern' : 'Anlegen'}
        </button>
      </div>
      {onDelete &&
        (canDelete ? (
          sure ? (
            <button type="button" className="danger-btn" onClick={onDelete}>
              Wirklich löschen?
            </button>
          ) : (
            <button type="button" className="link danger-text small" onClick={() => setSure(true)}>
              Gruppe löschen
            </button>
          )
        ) : (
          <p className="muted small">Löschen geht erst, wenn die Gruppe keine Ausgaben mehr enthält.</p>
        ))}
    </form>
  )
}
