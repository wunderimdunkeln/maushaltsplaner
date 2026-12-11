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

export type Household = { id: string; name: string; members: string[]; inviteCode: string }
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
    setProfile(null)
    setProfileReady(false)
    if (!user) return
    return onSnapshot(
      doc(db, 'users', user.uid),
      { includeMetadataChanges: true },
      (snap) => {
        // Fehlt das Profil nur im Offline-Cache, auf den Server warten (sonst erscheint kurz die Willkommensseite)
        if (!snap.exists() && snap.metadata.fromCache) return
        setProfile(snap.exists() ? (snap.data() as Profile) : null)
        setProfileReady(true)
      },
      () => setProfileReady(true),
    )
  }, [user])

  const householdId = profile?.householdId
  useEffect(() => {
    setHousehold(null)
    setHouseholdReady(false)
    if (!householdId) return
    return onSnapshot(
      doc(db, 'households', householdId),
      { includeMetadataChanges: true },
      (snap) => {
        if (!snap.exists() && snap.metadata.fromCache) return
        setHousehold(snap.exists() ? ({ id: snap.id, ...snap.data() } as Household) : null)
        setHouseholdReady(true)
      },
      // Kein Zugriff (z. B. Haushalt gelöscht): zurück zur Haushalts-Auswahl
      () => setHouseholdReady(true),
    )
  }, [householdId])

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
