import { doc, updateDoc } from 'firebase/firestore'
import { useCallback, useEffect, useMemo } from 'react'
import { auth, db } from './firebase'
import { useSession } from './session'

/** Vorname wie in den Benachrichtigungen (api/notify.ts): erstes Wort, bei E-Mail-Adressen der Teil vor dem @ */
function firstName(raw: string) {
  const base = raw.includes('@') ? raw.split('@')[0].split(/[._+-]/)[0] : raw.trim().split(/\s+/)[0]
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : ''
}

const NAMES_REFRESH_MS = 24 * 60 * 60 * 1000

/** Namen aller Mitglieder serverseitig aus ihren Profilen in den Haushalt übernehmen */
async function refreshMemberNames(householdId: string) {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error('nicht angemeldet')
  const res = await fetch('/api/member-names', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ householdId }),
  })
  if (!res.ok) throw new Error(`member-names ${res.status}`)
}

/**
 * Hinterlegt den eigenen Namen im Haushalt, damit die andere Person ihn sieht.
 * Läuft auf der Startseite, also bei jedem App-Start – egal welcher Tab offen ist.
 */
export function useSyncMyName() {
  const { household, user, profile } = useSession()
  const hid = household?.id
  const me = user?.uid
  const myName = profile?.displayName
  const storedName = (household as { memberNames?: Record<string, string> } | null)?.memberNames?.[me ?? '']
  useEffect(() => {
    if (hid && me && myName && myName !== storedName) {
      updateDoc(doc(db, 'households', hid), { [`memberNames.${me}`]: myName }).catch(() => {})
    }
  }, [hid, me, myName, storedName])
  // Höchstens einmal am Tag auch die Namen der anderen aus ihren Profilen holen
  // (vorher bei jedem App-Start: unnötiger Serveraufruf, Namen ändern sich selten)
  useEffect(() => {
    if (!hid || !me) return
    const key = `mhp-names-${hid}`
    let last = 0
    try {
      last = Number(localStorage.getItem(key)) || 0
    } catch {
      // egal
    }
    if (Date.now() - last < NAMES_REFRESH_MS) return
    refreshMemberNames(hid)
      .then(() => localStorage.setItem(key, String(Date.now())))
      .catch(() => {})
  }, [hid, me])
}

/** Mitglieder des Haushalts mit Vornamen */
export function useMembers() {
  const { household, user, profile } = useSession()
  const hid = household!.id
  const me = user!.uid
  const members = household!.members
  const storedNames = (household as { memberNames?: Record<string, string> }).memberNames
  const memberNames = useMemo(() => storedNames ?? {}, [storedNames])
  const myName = profile?.displayName

  const nameOf = useCallback(
    (uid: string) => {
      const n = memberNames[uid] ?? (uid === me ? myName : undefined)
      return (n && firstName(n)) || (uid === me ? 'Ich' : 'Andere Person')
    },
    [memberNames, me, myName],
  )

  const others = members.filter((m) => m !== me)
  /** Vorname der anderen Person im Haushalt (bei genau zwei Mitgliedern), sonst null */
  const partnerName = others.length === 1 && memberNames[others[0]] ? firstName(memberNames[others[0]]) || null : null

  return { hid, me, members, nameOf, partnerName }
}
