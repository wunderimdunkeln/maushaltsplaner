import { doc, getDoc, setDoc } from 'firebase/firestore'
import { lazy, Suspense, useEffect, useState } from 'react'
import { db } from '../firebase'
import { enablePush, pushState, registerDevice, sendTest, type PushState } from '../notifications'
import { logout, saveDisplayName, useSession } from '../session'
import TabIcon from '../components/TabIcon'
import { applyUpdate, checkForUpdate, fetchNewChanges, useUpdateState, type ChangelogEntry } from '../update'
import ShoppingList from '../shopping/ShoppingList'
import { useMembers, useSyncMyName } from '../members'

const extractUrl = (text: string) => text.match(/https?:\/\/[^\s"'<>]+/)?.[0] ?? ''

// Rezepte, Aufgaben und Kosten werden erst geladen, wenn man den Tab öffnet
const Recipes = lazy(() => import('../recipes/Recipes'))
const Tasks = lazy(() => import('../tasks/Tasks'))
const Costs = lazy(() => import('../costs/Costs'))

const tabs = [
  { id: 'shopping', label: 'Einkauf', icon: '🛒' },
  { id: 'recipes', label: 'Rezepte', icon: '🍲' },
  { id: 'tasks', label: 'Aufgaben', icon: '✅' },
  { id: 'costs', label: 'Kosten', icon: '💶' },
  { id: 'settings', label: 'Haushalt', icon: '🏠' },
] as const
type TabId = (typeof tabs)[number]['id']

const TAB_HASH: Record<TabId, string> = {
  shopping: 'einkauf',
  recipes: 'rezepte',
  tasks: 'aufgaben',
  costs: 'kosten',
  settings: 'haushalt',
}
function readTabFromHash(): TabId {
  const h = window.location.hash.slice(1).split('/')[0]
  const found = (Object.keys(TAB_HASH) as TabId[]).find((t) => TAB_HASH[t] === h)
  return found ?? 'shopping'
}

// Morgendliche Erinnerung an fällige Aufgaben (Einstellung pro Person in users/{uid}.taskReminders)
function TaskReminderToggle({ uid }: { uid: string }) {
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    getDoc(doc(db, 'users', uid))
      .then((d) => setOn(d.get('taskReminders') !== false))
      .catch(() => setOn(true))
  }, [uid])
  if (on === null) return null
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', textAlign: 'left' }}>
      <input
        type="checkbox"
        style={{ width: 'auto' }}
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked)
          setDoc(doc(db, 'users', uid), { taskReminders: e.target.checked }, { merge: true }).catch(() => {})
        }}
      />
      <span>Morgens an fällige Aufgaben erinnern</span>
    </label>
  )
}

function PushSettings() {
  const { user } = useSession()
  const { partnerName } = useMembers()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState('')
  useEffect(() => {
    pushState().then(setState)
  }, [])

  async function enable() {
    setBusy(true)
    setInfo('')
    try {
      await enablePush(user!.uid)
    } catch (e) {
      setInfo(`Registrierung fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setState(await pushState())
      setBusy(false)
    }
  }

  return (
    <section className="card stack">
      <h2>Benachrichtigungen</h2>
      {state === 'on' && (
        <>
          <p className="muted">Aktiv. Du erfährst, wenn sich etwas auf der Einkaufsliste tut, eine Aufgabe fällig ist oder neue Ausgaben eingetragen werden.</p>
          <TaskReminderToggle uid={user!.uid} />
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setInfo('Sende …')
              try {
                await registerDevice(user!.uid)
                setInfo(await sendTest())
              } catch (e) {
                setInfo(`Registrierung fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`)
              } finally {
                setBusy(false)
              }
            }}
          >
            Test-Benachrichtigung an mich
          </button>
        </>
      )}
      {info && <p className="small">{info}</p>}
      {state === 'off' && (
        <>
          <p className="muted">Bekomme eine Nachricht, wenn {partnerName ?? 'die andere Person'} etwas auf die Einkaufsliste setzt, abhakt oder eine Ausgabe einträgt.</p>
          <button className="primary" disabled={busy} onClick={enable}>
            Benachrichtigungen aktivieren
          </button>
        </>
      )}
      {state === 'denied' && (
        <p className="muted">Benachrichtigungen sind blockiert. Du kannst sie in den Einstellungen des Handys für diese App erlauben.</p>
      )}
      {state === 'not-installed' && (
        <p className="muted">Auf dem iPhone funktionieren Benachrichtigungen nur, wenn die App über "Zum Home-Bildschirm" installiert ist und von dort geöffnet wird.</p>
      )}
      {state === 'unsupported' && <p className="muted">Dieser Browser unterstützt keine Benachrichtigungen.</p>}
    </section>
  )
}

function NameSettings() {
  const { user, profile } = useSession()
  const [name, setName] = useState(profile?.displayName?.includes('@') ? '' : (profile?.displayName ?? ''))
  const [saved, setSaved] = useState(false)
  const dirty = name.trim() !== '' && name.trim() !== profile?.displayName
  return (
    <section className="card stack">
      <h2>Dein Name</h2>
      <p className="muted small">So erscheinst du in Benachrichtigungen.</p>
      <input placeholder="Vorname" value={name} onChange={(e) => { setName(e.target.value); setSaved(false) }} />
      <button
        className="primary"
        disabled={!dirty}
        onClick={async () => {
          await saveDisplayName(user!, name.trim())
          setSaved(true)
        }}
      >
        {saved ? 'Gespeichert ✓' : 'Speichern'}
      </button>
    </section>
  )
}

function BackupSettings() {
  const { household } = useSession()
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState('')
  return (
    <section className="card stack">
      <h2>Datensicherung</h2>
      <p className="muted small">
        Speichert Einkaufsliste, Rezepte, Aufgaben und Ausgaben als Datei. Auf dem Handy kannst du die Datei im Teilen-Menü
        direkt an die pCloud-App schicken.
      </p>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setInfo('Sammle Daten …')
          try {
            const { downloadBackup } = await import('../backup')
            setInfo(await downloadBackup(household!.id))
          } catch (e) {
            setInfo(`Sicherung fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`)
          } finally {
            setBusy(false)
          }
        }}
      >
        Sicherung herunterladen
      </button>
      {info && <p className="small">{info}</p>}
      <PcloudBackup />
    </section>
  )
}

// Automatische Sicherung in pCloud (Server legt jede Woche eine Datei ab)
type PcloudState = { connected: boolean; connectedBy?: string; account?: string; lastBackup?: string | null; lastError?: string | null }

async function pcloudCall(action: string, extra: Record<string, string> = {}) {
  const { auth } = await import('../firebase')
  const res = await fetch('/api/pcloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await auth.currentUser!.getIdToken()}` },
    body: JSON.stringify({ action, ...extra }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `Fehler ${res.status}`)
  return data
}

function PcloudBackup() {
  const { household } = useSession()
  const pc = (household as { pcloud?: PcloudState } | null)?.pcloud
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [form, setForm] = useState(false)
  const run = async (action: string, done?: (data: Record<string, unknown>) => void, extra?: Record<string, string>) => {
    setBusy(true)
    setInfo('')
    try {
      const data = await pcloudCall(action, extra)
      done?.(data)
    } catch (e) {
      setInfo(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  if (!pc?.connected) {
    if (!form)
      return (
        <>
          <p className="muted small">Oder automatisch: einmal mit pCloud verbinden, dann landet jede Woche eine Sicherung im Ordner „Maushaltsplaner-Sicherungen“.</p>
          <button onClick={() => setForm(true)}>☁️ Mit pCloud verbinden</button>
        </>
      )
    return (
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          run(
            'connect',
            (d) => {
              setPassword('')
              setInfo(d.count != null ? `Verbunden, ${d.count} Einträge gesichert.` : 'Verbunden, die erste Sicherung hat aber nicht geklappt.')
            },
            { email, password },
          )
        }}
      >
        <p className="muted small">
          Deine pCloud-Anmeldung. Das Passwort wird verschlüsselt auf dem Server gespeichert und nur für die Sicherung
          benutzt. Hast du bei pCloud die Zwei-Faktor-Anmeldung an, klappt es leider nicht.
        </p>
        <input type="email" placeholder="pCloud-E-Mail" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <input type="password" placeholder="pCloud-Passwort" autoComplete="off" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <div className="row2">
          <button type="button" onClick={() => setForm(false)}>
            Abbrechen
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Verbinde …' : 'Verbinden'}
          </button>
        </div>
        {info && <p className="small">{info}</p>}
      </form>
    )
  }
  const last = pc.lastBackup ? new Date(pc.lastBackup).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'noch keine'
  return (
    <>
      <p className="small">
        ☁️ Mit pCloud verbunden{pc.account ? ` (${pc.account})` : ''}. Wöchentliche Sicherung, zuletzt: {last}.
      </p>
      {pc.lastError && <p className="error small">Letzter Versuch fehlgeschlagen: {pc.lastError}</p>}
      <div className="row2">
        <button disabled={busy} onClick={() => run('backup', (d) => setInfo(`${d.count} Einträge in pCloud gesichert.`))}>
          Jetzt sichern
        </button>
        <button disabled={busy} onClick={() => confirm('Verbindung zu pCloud trennen?') && run('disconnect')}>
          Trennen
        </button>
      </div>
      {info && <p className="small">{info}</p>}
    </>
  )
}

const buildTime = new Date(__BUILD_TIME__).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })

function UpdateChanges() {
  const [changes, setChanges] = useState<ChangelogEntry[] | null>(null)
  useEffect(() => {
    fetchNewChanges().then(setChanges, () => setChanges([]))
  }, [])
  const items = changes?.flatMap((e) => e.items) ?? []
  if (items.length === 0) return null
  return (
    <div>
      <p className="small"><strong>Neu in dieser Version:</strong></p>
      <ul className="changes">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

function UpdateSettings() {
  const update = useUpdateState()
  if (update === 'available' || update === 'applying')
    return (
      <section className="card stack update-card">
        <h2>Neues Update verfügbar</h2>
        <p className="muted">Beim Aktualisieren lädt die App einmal kurz neu.</p>
        <UpdateChanges />
        <button className="primary" disabled={update === 'applying'} onClick={applyUpdate}>
          {update === 'applying' ? 'Wird aktualisiert …' : 'Jetzt aktualisieren'}
        </button>
      </section>
    )
  return (
    <section className="card stack">
      <h2>App-Version</h2>
      <p className="muted small">Stand: {buildTime}</p>
      {update === 'current' && <p className="small">Die App ist aktuell.</p>}
      <button disabled={update === 'checking'} onClick={() => checkForUpdate(true)}>
        {update === 'checking' ? 'Suche …' : 'Nach Updates suchen'}
      </button>
    </section>
  )
}

function Settings() {
  const { household, user } = useSession()
  const update = useUpdateState()
  if (!household) return null
  const updateReady = update === 'available' || update === 'applying'
  return (
    <div className="stack">
      {updateReady && <UpdateSettings />}
      <section className="card stack">
        <h2>{household.name}</h2>
        <p>Mitglieder: {household.members.length}</p>
        {household.members.length < 2 && (
          <>
            <p className="muted">Gib der Person, mit der du den Haushalt teilst, diesen Einladungscode:</p>
            <p className="code">{household.inviteCode}</p>
          </>
        )}
      </section>
      <NameSettings />
      <PushSettings />
      <BackupSettings />
      {!updateReady && <UpdateSettings />}
      <section className="card stack">
        <p className="muted">Angemeldet als {user?.displayName ?? user?.email}</p>
        <button onClick={logout}>Abmelden</button>
      </section>
    </div>
  )
}

// Link, der über "Teilen" an die App geschickt wurde (Android)
function readSharedUrl() {
  const p = new URLSearchParams(window.location.search)
  return extractUrl([p.get('url'), p.get('text'), p.get('title')].filter(Boolean).join(' '))
}

// Geteilter Rezepttext ohne Link (z. B. aus einer anderen Rezept-App)
function readSharedText() {
  const p = new URLSearchParams(window.location.search)
  const text = [p.get('title'), p.get('text')].filter(Boolean).join('\n').trim()
  return !readSharedUrl() && text.length > 30 ? text : ''
}

export default function Home() {
  const [sharedUrl, setSharedUrl] = useState(readSharedUrl)
  const [sharedText, setSharedText] = useState(readSharedText)
  const [tab, setTabState] = useState<TabId>(sharedUrl || sharedText ? 'recipes' : readTabFromHash())
  // Aktuellen Tab in der Adresse merken (#rezepte usw.), damit Neuladen auf derselben Seite landet
  const [visited, setVisited] = useState(() => new Set<TabId>([tab]))
  const setTab = (t: TabId) => {
    setTabState(t)
    setVisited((v) => (v.has(t) ? v : new Set(v).add(t)))
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${TAB_HASH[t]}`)
  }
  const { user } = useSession()
  useSyncMyName()
  // Geräte-Token aktuell halten, wenn Benachrichtigungen schon erlaubt sind
  useEffect(() => {
    if (!user) return
    pushState().then((s) => {
      if (s === 'on') registerDevice(user.uid).catch(() => {})
    })
  }, [user])
  const renderTab = (id: TabId) => {
    switch (id) {
      case 'shopping':
        return <ShoppingList />
      case 'recipes':
        return (
          <Recipes
            sharedUrl={sharedUrl}
            sharedText={sharedText}
            onSharedHandled={() => {
              setSharedUrl('')
              setSharedText('')
              window.history.replaceState(null, '', '/#rezepte')
            }}
          />
        )
      case 'tasks':
        return <Tasks />
      case 'costs':
        return <Costs />
      case 'settings':
        return <Settings />
    }
  }
  const update = useUpdateState()
  const updateAvailable = update === 'available'
  const current = tabs.find((t) => t.id === tab)!
  return (
    <div className="app">
      <header className="topbar">{current.label}</header>
      <main className="content">
        {/* Einmal geöffnete Tabs bleiben im Hintergrund bestehen: Zurückwechseln geht sofort,
            ohne Daten neu zu laden. Nie geöffnete Tabs werden gar nicht erst geladen. */}
        {tabs.map(
          (t) =>
            visited.has(t.id) && (
              <div key={t.id} hidden={t.id !== tab}>
                <Suspense fallback={<p className="muted placeholder">Lädt …</p>}>{renderTab(t.id)}</Suspense>
              </div>
            ),
        )}
      </main>
      <nav className="tabbar">
        {tabs.map((t) => (
          <button key={t.id} className={t.id === tab ? 'active' : ''} onClick={() => setTab(t.id)}>
            <span className="icon">
              <TabIcon id={t.id} />
              {t.id === 'settings' && updateAvailable && <span className="badge-alert" aria-label="Update verfügbar">!</span>}
            </span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
