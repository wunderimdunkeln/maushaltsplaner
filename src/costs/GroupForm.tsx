import Icon, { useIconText } from '../components/Icon'
import { useState, type FormEvent } from 'react'
import { SaveStatus, useAutoSave } from '../components/autosave'
import { GROUP_ICONS, type ExpenseGroup } from './money'

type Props = {
  initial?: ExpenseGroup
  isDefault?: boolean
  /** Anzahl Einträge in der Gruppe (zum Löschen müssen sie verschoben werden) */
  entryCount?: number
  /** Gruppen, in die die Einträge beim Löschen verschoben werden können */
  moveTargets?: ExpenseGroup[]
  onSave: (name: string, icon: string, makeDefault: boolean) => Promise<void>
  /** Beim Bearbeiten: jede Änderung direkt speichern */
  onAutoSave?: (name: string, icon: string, makeDefault: boolean) => Promise<void>
  onDelete?: (moveTo: string | null) => Promise<void>
  onCancel: () => void
}

export default function GroupForm({
  initial,
  isDefault = false,
  entryCount = 0,
  moveTargets = [],
  onSave,
  onAutoSave,
  onDelete,
  onCancel,
}: Props) {
  const [name, setName] = useState(initial?.name ?? '')
  const iconText = useIconText()
  const [icon, setIcon] = useState(initial?.icon ?? GROUP_ICONS[1])
  const [makeDefault, setMakeDefault] = useState(isDefault)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [moveTo, setMoveTo] = useState(moveTargets[0]?.id ?? '')

  const auto = !!initial && !!onAutoSave
  const { state: saveState } = useAutoSave(
    auto && name.trim() ? { name: name.trim(), icon, makeDefault } : null,
    onAutoSave && ((v) => onAutoSave(v.name, v.icon, v.makeDefault)),
  )

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (auto) {
      ;(document.activeElement as HTMLElement | null)?.blur()
      return
    }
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
            <Icon e={i} />
          </button>
        ))}
      </div>
      <label className="split-row">
        <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} />
        <span className="split-name">Standardgruppe (Schnell-Knopf „+ Ausgabe“ in der Übersicht)</span>
      </label>
      {auto ? (
        <>
          <SaveStatus state={saveState} invalid={name.trim() ? undefined : 'Ohne Namen wird nicht gespeichert'} />
          <button type="button" className="primary" onClick={onCancel}>
            Fertig
          </button>
        </>
      ) : (
        <div className="form-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button className="primary" disabled={busy || !name.trim()}>
            Anlegen
          </button>
        </div>
      )}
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
                      {iconText(g.icon, g.name)}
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
