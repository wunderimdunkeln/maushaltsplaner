import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'
import { verifyUser } from './_lib/auth.js'
import { isQuietNow, type QuietHours } from './_lib/quiet.js'
import { checkCron } from './_lib/cron.js'

// Erinnerungen (households/{id}/reminders) zur eingestellten Uhrzeit an alle im Haushalt schicken.
//
// Ausgelöst wird die Funktion
//  - regelmäßig von einem externen Zeitplan-Dienst (z. B. cron-job.org alle 5 Minuten) mit
//    "Authorization: Bearer <CRON_SECRET>" → prüft alle Haushalte,
//  - zusätzlich beim Öffnen der App mit dem Anmelde-Token → prüft nur den eigenen Haushalt.
//
// Wer gerade Nachtruhe hat, bekommt die Erinnerung, sobald die Nachtruhe vorbei ist.
// Erinnerungen, die länger als MAX_LATE zurückliegen (z. B. weil der Zeitplan ausgefallen war), werden verworfen.

type Reminder = { title?: string; body?: string; fireAt?: number; pending?: string[]; done?: boolean }

const MAX_LATE = 12 * 60 * 60 * 1000

async function processHousehold(
  db: import('firebase-admin/firestore').Firestore,
  hid: string,
  now: number,
): Promise<number> {
  const { getMessaging } = await import('firebase-admin/messaging')
  const { FieldValue } = await import('firebase-admin/firestore')
  const household = await db.doc(`households/${hid}`).get()
  const members: string[] = household.get('members') ?? []
  const due = (await db.collection(`households/${hid}/reminders`).where('done', '==', false).get()).docs.filter(
    (d) => ((d.get('fireAt') as number | undefined) ?? Infinity) <= now,
  )
  let sent = 0
  const profiles = new Map<string, FirebaseFirestore.DocumentSnapshot>()
  const profileOf = async (uid: string) => {
    if (!profiles.has(uid)) profiles.set(uid, await db.doc(`users/${uid}`).get())
    return profiles.get(uid)!
  }

  for (const doc of due) {
    const r = doc.data() as Reminder
    if (now - (r.fireAt ?? now) > MAX_LATE) {
      await doc.ref.update({ done: true, pending: [], expired: true })
      continue
    }
    const pending = (r.pending ?? members).filter((u) => members.includes(u))
    const still: string[] = []
    for (const uid of pending) {
      const profile = await profileOf(uid)
      if (isQuietNow(profile.get('quietHours') as QuietHours | undefined, new Date(now))) {
        still.push(uid) // nach der Nachtruhe nachholen
        continue
      }
      const tokens = (profile.get('fcmTokens') as string[] | undefined) ?? []
      if (!tokens.length) continue
      const result = await getMessaging().sendEachForMulticast({
        tokens,
        data: { title: `⏰ ${r.title ?? 'Erinnerung'}`, body: r.body || 'Erinnerung für den Haushalt', url: '/#aufgaben' },
        webpush: { headers: { Urgency: 'high', TTL: '3600' } },
      })
      sent += result.successCount
      await Promise.all(
        result.responses.map((x, i) => {
          const code = x.error?.code ?? ''
          if (code.includes('registration-token-not-registered') || code.includes('invalid-argument')) {
            return profile.ref.update({ fcmTokens: FieldValue.arrayRemove(tokens[i]) })
          }
        }),
      )
    }
    await doc.ref.update({ pending: still, done: still.length === 0, ...(still.length === 0 ? { sentAt: now } : {}) })
  }
  return sent
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const auth = req.headers.authorization ?? ''
    const cronError = checkCron(req)
    const byCron = cronError === null
    await initAdmin()
    const { getFirestore } = await import('firebase-admin/firestore')
    const db = getFirestore()
    const now = Date.now()

    if (byCron) {
      let sent = 0
      const households = await db.collection('households').get()
      for (const h of households.docs) sent += await processHousehold(db, h.id, now)
      return res.status(200).json({ households: households.size, sent })
    }

    // Aufruf aus der App: nur den eigenen Haushalt
    if (req.method !== 'POST') return res.status(401).json({ error: cronError })
    const uid = await verifyUser(auth)
    const { householdId } = (req.body ?? {}) as { householdId?: string }
    if (!householdId) return res.status(400).end()
    const household = await db.doc(`households/${householdId}`).get()
    if (!((household.get('members') as string[] | undefined) ?? []).includes(uid)) return res.status(403).end()
    const sent = await processHousehold(db, householdId, now)
    return res.status(200).json({ sent })
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e) })
  }
}
