import { useState } from 'react'
import { logout, useSession } from '../session'
import ShoppingList from '../shopping/ShoppingList'

const tabs = [
  { id: 'shopping', label: 'Einkauf', icon: '🛒' },
  { id: 'recipes', label: 'Rezepte', icon: '🍲' },
  { id: 'tasks', label: 'Aufgaben', icon: '✅' },
  { id: 'costs', label: 'Kosten', icon: '💶' },
  { id: 'settings', label: 'Haushalt', icon: '🏠' },
] as const
type TabId = (typeof tabs)[number]['id']

function Placeholder({ text }: { text: string }) {
  return <p className="muted placeholder">{text}</p>
}

function Settings() {
  const { household, user } = useSession()
  if (!household) return null
  return (
    <div className="stack">
      <section className="card stack">
        <h2>{household.name}</h2>
        <p>Mitglieder: {household.members.length}</p>
        {household.members.length < 2 && (
          <>
            <p className="muted">Gib deinem Partner diesen Einladungscode:</p>
            <p className="code">{household.inviteCode}</p>
          </>
        )}
      </section>
      <section className="card stack">
        <p className="muted">Angemeldet als {user?.displayName ?? user?.email}</p>
        <button onClick={logout}>Abmelden</button>
      </section>
    </div>
  )
}

export default function Home() {
  const [tab, setTab] = useState<TabId>('shopping')
  const current = tabs.find((t) => t.id === tab)!
  return (
    <div className="app">
      <header className="topbar">{current.label}</header>
      <main className="content">
        {tab === 'shopping' && <ShoppingList />}
        {tab === 'recipes' && <Placeholder text="Rezepte kommen in Schritt 3." />}
        {tab === 'tasks' && <Placeholder text="Aufgaben folgen später." />}
        {tab === 'costs' && <Placeholder text="Die Kostenteilung folgt später." />}
        {tab === 'settings' && <Settings />}
      </main>
      <nav className="tabbar">
        {tabs.map((t) => (
          <button key={t.id} className={t.id === tab ? 'active' : ''} onClick={() => setTab(t.id)}>
            <span className="icon">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
