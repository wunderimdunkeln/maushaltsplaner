import { doc, updateDoc } from 'firebase/firestore'
import { useCallback, useEffect, useMemo } from 'react'
import { db } from './firebase'
import { useSession } from './session'

/** Mitglieder des Haushalts mit Vornamen. Hinterlegt den eigenen Namen im Haushalt, damit der Partner ihn sieht. */
export function useMembers() {
  const { household, user, profile } = useSession()
  const hid = household!.id
  const me = user!.uid
  const members = household!.members
  const storedNames = (household as { memberNames?: Record<string, string> }).memberNames
  const memberNames = useMemo(() => storedNames ?? {}, [storedNames])

  const myName = profile?.displayName
  const storedName = memberNames[me]
  useEffect(() => {
    if (myName && myName !== storedName) {
      updateDoc(doc(db, 'households', hid), { [`memberNames.${me}`]: myName }).catch(() => {})
    }
  }, [hid, me, myName, storedName])

  const nameOf = useCallback(
    (uid: string) => {
      const n = memberNames[uid]
      if (!n) return uid === me ? 'Ich' : 'Partner'
      return n.includes('@') ? n.split('@')[0] : n
    },
    [memberNames, me],
  )

  return { hid, me, members, nameOf }
}
