import { lazy, Suspense } from 'react'
import Home from './pages/Home'
import { SessionProvider, useSession } from './session'

// Anmeldung und Haushalts-Einrichtung braucht man selten: erst bei Bedarf laden
const Login = lazy(() => import('./pages/Login'))
const HouseholdSetup = lazy(() => import('./pages/HouseholdSetup'))

const Loading = () => <main className="center muted">Lädt …</main>

function Router() {
  const { loading, user, household } = useSession()
  if (loading) return <Loading />
  if (!user) return <Login />
  if (!household) return <HouseholdSetup />
  return <Home />
}

export default function App() {
  return (
    <SessionProvider>
      <Suspense fallback={<Loading />}>
        <Router />
      </Suspense>
    </SessionProvider>
  )
}
