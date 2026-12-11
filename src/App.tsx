import Home from './pages/Home'
import HouseholdSetup from './pages/HouseholdSetup'
import Login from './pages/Login'
import { SessionProvider, useSession } from './session'

function Router() {
  const { loading, user, household } = useSession()
  if (loading) return <main className="center muted">Lädt …</main>
  if (!user) return <Login />
  if (!household) return <HouseholdSetup />
  return <Home />
}

export default function App() {
  return (
    <SessionProvider>
      <Router />
    </SessionProvider>
  )
}
