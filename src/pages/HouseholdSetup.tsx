import { useState } from 'react'
import { createHousehold, joinHousehold, logout, useSession } from '../session'

export default function HouseholdSetup() {
  const { user } = useSession()
  const [name, setName] = useState('Unser Haushalt')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setError('')
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Etwas ist schiefgelaufen.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="center">
      <h1>Willkommen!</h1>
      <p className="muted">Lege einen Haushalt an oder tritt einem bestehenden Haushalt mit Einladungscode bei.</p>
      <section className="card stack">
        <h2>Neuer Haushalt</h2>
        <input value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary" disabled={busy || !name.trim()} onClick={() => run(() => createHousehold(user!, name.trim()))}>
          Haushalt anlegen
        </button>
      </section>
      <section className="card stack">
        <h2>Einladungscode</h2>
        <input
          placeholder="z. B. K7P2QX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoCapitalize="characters"
        />
        <button disabled={busy || code.trim().length < 6} onClick={() => run(() => joinHousehold(user!, code))}>
          Beitreten
        </button>
      </section>
      {error && <p className="error">{error}</p>}
      <button className="link" onClick={logout}>
        Abmelden
      </button>
    </main>
  )
}
