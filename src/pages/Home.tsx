import { doc, getDoc, setDoc } from 'firebase/firestore'
import { EggTimerButton, TimerAlarm } from '../recipes/EggTimer'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { db } from '../firebase'
import { enablePush, pushState, registerDevice, sendTest, type PushState } from '../notifications'
import { logout, saveDisplayName, useSession } from '../session'
import TabIcon from '../components/TabIcon'
import { ACCENTS, getAccent, getMode, setAccent, setIconStyle, setMode, type IconStyle, type Mode } from '../theme'
import Icon, { LineIcon, useIconStyle } from '../components/Icon'
import { useChangeCounts, type CountedTab } from '../changeCounts'
import { applyUpdate, checkForUpdate, fetchNewChanges, useUpdateState, type ChangelogEntry } from '../update'
import ShoppingList from '../shopping/ShoppingList'
import { useMembers, useSyncMyName } from '../members'
import { useVacationResume, VacationCard } from '../household/vacation'
import { BackScope, installBackButton, replaceUrl, useBack } from '../backButton'

const extractUrl = (text: string) => text.match(/https?:\/\/[^\s"'<>]+/)?.[0] ?? ''

// Rezepte, Aufgaben und Kosten werden erst geladen, wenn man den Tab öffnet
const Recipes = lazy(() => import('../recipes/Recipes'))
const Tasks = lazy(() => import('../tasks/Tasks'))
const Costs = lazy(() => import('../costs/Costs'))
const HouseholdTab = lazy(() => import('../household/HouseholdTab'))
const Search = lazy(() => import('../search/Search'))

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

// Nachtruhe: in dieser Zeit bekommt die Person keine Benachrichtigungen (users/{uid}.quietHours, geprüft in api/_lib/quiet.ts)
type Quiet = { enabled: boolean; from: string; to: string }
const QUIET_DEFAULT: Quiet = { enabled: true, from: '22:00', to: '07:00' }
function QuietHoursSettings({ uid }: { uid: string }) {
  const [q, setQ] = useState<Quiet | null>(null)
  useEffect(() => {
    getDoc(doc(db, 'users', uid))
      .then((d) => setQ({ ...QUIET_DEFAULT, ...((d.get('quietHours') as Partial<Quiet> | undefined) ?? {}) }))
      .catch(() => setQ(QUIET_DEFAULT))
  }, [uid])
  if (!q) return null
  const save = (next: Quiet) => {
    setQ(next)
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin'
    setDoc(doc(db, 'users', uid), { quietHours: { ...next, tz } }, { merge: true }).catch(() => {})
  }
  return (
    <div className="stack" style={{ gap: '0.5rem' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', textAlign: 'left' }}>
        <input type="checkbox" style={{ width: 'auto' }} checked={q.enabled} onChange={(e) => save({ ...q, enabled: e.target.checked })} />
        <span>Nachtruhe: nachts keine Benachrichtigungen</span>
      </label>
      {q.enabled && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span className="muted">von</span>
          <input type="time" value={q.from} onChange={(e) => e.target.value && save({ ...q, from: e.target.value })} />
          <span className="muted">bis</span>
          <input type="time" value={q.to} onChange={(e) => e.target.value && save({ ...q, to: e.target.value })} />
        </div>
      )}
    </div>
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
          <QuietHoursSettings uid={user!.uid} />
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

function AppearanceSettings() {
  const [mode, setModeState] = useState<Mode>(getMode)
  const [accent, setAccentState] = useState(getAccent)
  const iconStyle = useIconStyle()
  const modes: { id: Mode; label: string; icon: string }[] = [
    { id: 'light', label: 'Hell', icon: '☀️' },
    { id: 'dark', label: 'Dunkel', icon: '🌙' },
    { id: 'system', label: 'System', icon: '📱' },
  ]
  const iconStyles: { id: IconStyle; label: string }[] = [
    { id: 'color', label: 'Bunt' },
    { id: 'line', label: 'Reduziert' },
  ]
  const preview = ['🥦', '🥖', '🧀', '🥤', '🧻']
  return (
    <section className="card stack">
      <h2>Darstellung</h2>
      <div className="segmented" role="radiogroup" aria-label="Hell oder dunkel">
        {modes.map((m) => (
          <button
            key={m.id}
            role="radio"
            aria-checked={mode === m.id}
            className={mode === m.id ? 'active' : ''}
            onClick={() => {
              setMode(m.id)
              setModeState(m.id)
            }}
          >
            <Icon e={m.icon} /> {m.label}
          </button>
        ))}
      </div>
      <p className="muted small">Symbole</p>
      <div className="segmented icon-style" role="radiogroup" aria-label="Symbolstil">
        {iconStyles.map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={iconStyle === s.id}
            className={iconStyle === s.id ? 'active' : ''}
            onClick={() => setIconStyle(s.id)}
          >
            <span className="icon-preview" aria-hidden="true">
              {preview.map((e) => (s.id === 'line' ? <LineIcon key={e} emoji={e} /> : <span key={e}>{e}</span>))}
            </span>
            {s.label}
          </button>
        ))}
      </div>
      <p className="muted small">Farbe</p>
      <div className="swatches" role="radiogroup" aria-label="Farbschema">
        {ACCENTS.map((a) => (
          <button
            key={a.id}
            role="radio"
            aria-checked={accent === a.id}
            aria-label={a.label}
            title={a.label}
            className={accent === a.id ? 'swatch active' : 'swatch'}
            style={{ background: a.color }}
            onClick={() => {
              setAccent(a.id)
              setAccentState(a.id)
            }}
          >
            {accent === a.id ? '✓' : ''}
          </button>
        ))}
      </div>
      <p className="muted small">Gilt nur für dieses Gerät.</p>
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
        Speichert Einkaufsliste, Rezepte, Aufgaben und Ausgaben als Datei. Am besten ab und zu machen und die Datei
        z. B. in iCloud oder Google Drive ablegen.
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
    </section>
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
  const settings = (
    <div className="stack">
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
      <VacationCard />
      <NameSettings />
      <AppearanceSettings />
      <PushSettings />
      <BackupSettings />
      {!updateReady && <UpdateSettings />}
      <section className="card stack">
        <p className="muted">Angemeldet als {user?.displayName ?? user?.email}</p>
        <button onClick={logout}>Abmelden</button>
      </section>
    </div>
  )
  return (
    <div className="stack">
      {updateReady && <UpdateSettings />}
      <HouseholdTab settings={settings} />
    </div>
  )
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </svg>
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
  // Tippen auf eine Benachrichtigung ändert nur die Adresse (#rezepte usw.): Tab nachziehen
  useEffect(() => {
    const onHash = () => {
      // auch noch nie geöffnete Tabs laden (z. B. Sprung aus der Suche oder einer Benachrichtigung)
      const t = readTabFromHash()
      setTabState(t)
      setVisited((v) => (v.has(t) ? v : new Set(v).add(t)))
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  // Jeder Tab hat seine eigene Scrollposition: beim Wechsel die gemerkte wiederherstellen
  // (beim ersten Öffnen ganz oben), statt die des vorherigen Tabs zu übernehmen.
  const scrollPos = useRef(new Map<TabId, number>())
  const tabRef = useRef(tab)
  useEffect(() => {
    const onScroll = () => scrollPos.current.set(tabRef.current, window.scrollY)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useLayoutEffect(() => {
    if (tabRef.current === tab) return
    tabRef.current = tab
    window.scrollTo(0, scrollPos.current.get(tab) ?? 0)
  }, [tab])
  const setTab = (t: TabId) => {
    setTabState(t)
    setVisited((v) => (v.has(t) ? v : new Set(v).add(t)))
    replaceUrl(`${window.location.pathname}${window.location.search}#${TAB_HASH[t]}`)
  }
  // Zurück-Taste: offene Fenster/Unteransichten schließen, sonst zum Einkauf-Tab; nie die App beenden
  const setTabRef = useRef(setTab)
  useLayoutEffect(() => {
    setTabRef.current = setTab
  })
  useEffect(
    () =>
      installBackButton(
        () => tabRef.current,
        () => {
          if (tabRef.current !== 'shopping') setTabRef.current('shopping')
        },
      ),
    [],
  )
  const { user } = useSession()
  useSyncMyName()
  useVacationResume()
  const [searchOpen, setSearchOpen] = useState(false)
  useBack(searchOpen, () => setSearchOpen(false))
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
              replaceUrl('/#rezepte')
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
  const { household } = useSession()
  const changeCounts = useChangeCounts(user?.uid, household?.id, tab)
  const current = tabs.find((t) => t.id === tab)!
  return (
    <div className="app">
      <header className="topbar">
        <span>{current.label}</span>
        <span className="topbar-actions">
          <button className="topbar-btn" aria-label="Suchen" onClick={() => setSearchOpen(true)}>
            <SearchIcon />
          </button>
        {/* Eieruhr: im Rezepte-Tab immer, sonst nur solange ein Timer läuft */}
        <EggTimerButton compact={tab !== 'recipes'} />
        </span>
      </header>
      {searchOpen && household && (
        <Suspense fallback={null}>
          <Search hid={household.id} onClose={() => setSearchOpen(false)} />
        </Suspense>
      )}
      <TimerAlarm />
      <main className="content">
        {/* Einmal geöffnete Tabs bleiben im Hintergrund bestehen: Zurückwechseln geht sofort,
            ohne Daten neu zu laden. Nie geöffnete Tabs werden gar nicht erst geladen. */}
        {tabs.map(
          (t) =>
            visited.has(t.id) && (
              <div key={t.id} hidden={t.id !== tab}>
                <BackScope.Provider value={t.id}>
                  <Suspense fallback={<p className="muted placeholder">Lädt …</p>}>{renderTab(t.id)}</Suspense>
                </BackScope.Provider>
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
              {t.id !== 'settings' && t.id !== tab && changeCounts[t.id as CountedTab] > 0 && (
                <span className="badge-count" aria-label={`${changeCounts[t.id as CountedTab]} Änderungen`}>
                  {changeCounts[t.id as CountedTab] > 9 ? '9+' : changeCounts[t.id as CountedTab]}
                </span>
              )}
            </span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
