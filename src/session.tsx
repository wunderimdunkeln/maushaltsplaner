import { onAuthStateChanged, signOut, updateProfile, type User } from 'firebase/auth'
import {
  arrayUnion,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { auth, db } from './firebase'

/** Zusätzliche Einkaufslisten (die Supermarkt-Liste „main“ gibt es immer) */
export type ShoppingListInfo = { id: string; name: string; icon: string }
/** Urlaub: Aufgaben-Erinnerungen pausieren; danach werden Termine einmal nachgezogen (resumed) */
export type Vacation = { from: string; to: string; pauseReminders: boolean; resumed?: boolean }
export type Household = {
  id: string
  name: string
  members: string[]
  inviteCode: string
  shoppingLists?: ShoppingListInfo[]
  vacation?: Vacation | null
}
type Profile = { displayName: string; householdId?: string }

type Session = {
  loading: boolean
  user: User | null
  profile: Profile | null
  household: Household | null
}

const SessionContext = createContext<Session>({
  loading: true,
  user: null,
  profile: null,
  household: null,
})

// Profil und Haushalt lokal zwischenspeichern, damit die App beim Öffnen sofort startet
// und nicht erst auf die Datenbank warten muss (die Live-Daten kommen direkt danach).
const cacheKey = (uid: string) => `mhp-session-${uid}`
function readCache(uid: string): { profile?: Profile; household?: Household } {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(uid)) ?? '{}')
  } catch {
    return {}
  }
}
function writeCache(uid: string, patch: { profile?: Profile | null; household?: Household | null }) {
  try {
    localStorage.setItem(cacheKey(uid), JSON.stringify({ ...readCache(uid), ...patch }))
  } catch {
    // Speicher voll o. ä.: nicht schlimm
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileReady, setProfileReady] = useState(false)
  const [household, setHousehold] = useState<Household | null>(null)
  const [householdReady, setHouseholdReady] = useState(false)

  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        setUser(u)
        setAuthReady(true)
      }),
    [],
  )

  useEffect(() => {
    const cached = user ? readCache(user.uid) : {}
    setProfile(cached.profile ?? null)
    setProfileReady(!!cached.profile)
    if (!user) return
    return onSnapshot(
      doc(db, 'users', user.uid),
      { includeMetadataChanges: true },
      (snap) => {
        // Fehlt das Profil nur im Offline-Cache, auf den Server warten (sonst erscheint kurz die Willkommensseite)
        if (!snap.exists() && snap.metadata.fromCache) return
        const p = snap.exists() ? (snap.data() as Profile) : null
        setProfile(p)
        setProfileReady(true)
        writeCache(user.uid, { profile: p })
      },
      () => setProfileReady(true),
    )
  }, [user])

  const householdId = profile?.householdId
  const uid = user?.uid
  useEffect(() => {
    const cached = uid ? readCache(uid).household : undefined
    const fromCache = cached && cached.id === householdId ? cached : null
    setHousehold(fromCache)
    setHouseholdReady(!!fromCache)
    if (!householdId) return
    return onSnapshot(
      doc(db, 'households', householdId),
      { includeMetadataChanges: true },
      (snap) => {
        if (!snap.exists() && snap.metadata.fromCache) return
        const h = snap.exists() ? ({ id: snap.id, ...snap.data() } as Household) : null
        setHousehold(h)
        setHouseholdReady(true)
        if (uid) writeCache(uid, { household: h })
      },
      // Kein Zugriff (z. B. Haushalt gelöscht): zurück zur Haushalts-Auswahl
      () => setHouseholdReady(true),
    )
  }, [householdId, uid])

  const loading =
    !authReady || (!!user && !profileReady) || (!!householdId && !householdReady)

  return (
    <SessionContext.Provider value={{ loading, user, profile, household }}>
      {children}
    </SessionContext.Provider>
  )
}

export const useSession = () => useContext(SessionContext)

function newInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

export async function createHousehold(user: User, name: string) {
  const hRef = doc(db, 'households', crypto.randomUUID())
  const inviteCode = newInviteCode()
  const batch = writeBatch(db)
  batch.set(hRef, { name, members: [user.uid], inviteCode, createdAt: serverTimestamp() })
  batch.set(doc(db, 'invites', inviteCode), { householdId: hRef.id })
  batch.set(
    doc(db, 'users', user.uid),
    { displayName: nameOf(user), householdId: hRef.id },
    { merge: true },
  )
  await batch.commit()
}

export async function joinHousehold(user: User, rawCode: string) {
  const code = rawCode.trim().toUpperCase()
  const invite = await getDoc(doc(db, 'invites', code))
  if (!invite.exists()) throw new Error('Diesen Einladungscode gibt es nicht.')
  const householdId = invite.data().householdId as string
  const userRef = doc(db, 'users', user.uid)
  // Der Code im eigenen Profil beweist gegenüber den Sicherheitsregeln die Einladung.
  await setDoc(
    userRef,
    { displayName: nameOf(user), joinCode: code },
    { merge: true },
  )
  await updateDoc(doc(db, 'households', householdId), { members: arrayUnion(user.uid) })
  await setDoc(userRef, { householdId }, { merge: true })
}

export const logout = () => signOut(auth)

export async function saveDisplayName(user: User, name: string) {
  await updateProfile(user, { displayName: name })
  await setDoc(doc(db, 'users', user.uid), { displayName: name }, { merge: true })
}

/** Name fürs Profil: Anzeigename aus dem Konto (auth.currentUser ist nach dem Registrieren aktueller) */
const nameOf = (user: User) => auth.currentUser?.displayName ?? user.displayName ?? user.email ?? 'Ich'
