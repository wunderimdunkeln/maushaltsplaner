import { doc, updateDoc } from 'firebase/firestore'
import { useCallback, useEffect, useMemo } from 'react'
import { db } from './firebase'
import { useSession } from './session'

/** Vorname aus dem gespeicherten Anzeigenamen (bei E-Mail-Adressen der Teil vor dem @) */
const firstName = (n: string) => (n.includes('@') ? n.split('@')[0] : n)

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
      if (!n) return uid === me ? 'Ich' : 'Andere Person'
      return firstName(n)
    },
    [memberNames, me, myName],
  )

  const others = members.filter((m) => m !== me)
  /** Vorname der anderen Person im Haushalt (bei genau zwei Mitgliedern), sonst null */
  const partnerName = others.length === 1 && memberNames[others[0]] ? firstName(memberNames[others[0]]) : null

  return { hid, me, members, nameOf, partnerName }
}
