import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'
import { verifyUser } from './_lib/auth.js'
import { isQuietNow, type QuietHours } from './_lib/quiet.js'
import { checkCron } from './_lib/cron.js'
import { nextOccurrence, type SeriesLike } from './_lib/reminderSeries.js'

// Erinnerungen (households/{id}/reminders) zur eingestellten Uhrzeit an alle im Haushalt schicken.
//
// Ausgelöst wird die Funktion
//  - regelmäßig von einem externen Zeitplan-Dienst (z. B. cron-job.org alle 5 Minuten) mit
//    "Authorization: Bearer <CRON_SECRET>" → prüft alle Haushalte,
//  - zusätzlich beim Öffnen der App mit dem Anmelde-Token → prüft nur den eigenen Haushalt.
//
// Wer gerade Nachtruhe hat, bekommt die verpassten Erinnerungen nach der Nachtruhe als einen Gesamtbericht.
// Erinnerungen, die länger als MAX_LATE zurückliegen (z. B. weil der Zeitplan ausgefallen war), werden verworfen.

type Reminder = { title?: string; body?: string; fireAt?: number; pending?: string[]; done?: boolean } & Partial<SeriesLike>

/** Wiederkehrende Erinnerung: auf den nächsten Termin vorrücken; sonst erledigt */
function finish(r: Reminder, members: string[], now: number, extra: Record<string, unknown> = {}) {
  const next = r.date && r.time ? nextOccurrence(r as SeriesLike, Math.max(now, r.fireAt ?? 0)) : null
  if (next) return { date: next.date, fireAt: next.fireAt, dates: next.dates, pending: members, done: false, lastSentAt: now }
  return { done: true, pending: [], ...extra }
}

const MAX_LATE = 16 * 60 * 60 * 1000
const FULL_SWEEP = 6 * 60 * 60 * 1000

async function processHousehold(
  db: import('firebase-admin/firestore').Firestore,
  hid: string,
  now: number,
): Promise<number> {
  const { getMessaging } = await import('firebase-admin/messaging')
  const { FieldValue } = await import('firebase-admin/firestore')
  const household = await db.doc(`households/${hid}`).get()
  const members: string[] = household.get('members') ?? []
  // Lesezugriffe sparen (Firestore-Gratiskontingent: 50.000 pro Tag): Normalerweise nur Erinnerungen lesen,
  // die in den letzten MAX_LATE fällig wurden. Alle FULL_SWEEP einmal alle offenen lesen, damit auch länger
  // verpasste Termine verworfen bzw. Serien weitergeschaltet werden (z. B. nachdem der Zeitplan ausgefallen war).
  const col = db.collection(`households/${hid}/reminders`)
  const lastSweep = (household.get('remindersSweptAt') as number | undefined) ?? 0
  const fullSweep = now - lastSweep > FULL_SWEEP
  const snap = fullSweep
    ? await col.where('done', '==', false).get()
    : await col.where('fireAt', '>=', now - MAX_LATE).where('fireAt', '<=', now).get()
  if (fullSweep) await household.ref.update({ remindersSweptAt: now })
  const due = snap.docs.filter(
    (d) => d.get('done') === false && ((d.get('fireAt') as number | undefined) ?? Infinity) <= now,
  )
  // Urlaub mit pausierten Erinnerungen: fällige Erinnerungen still als erledigt markieren
  const vacation = household.get('vacation') as { from?: string; to?: string; pauseReminders?: boolean } | undefined
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(now))
  if (vacation?.pauseReminders && vacation.from && vacation.to && vacation.from <= day && day <= vacation.to) {
    for (const d of due) await d.ref.update({ done: true, pending: [], skipped: 'vacation' })
    return 0
  }
  let sent = 0
  const profiles = new Map<string, FirebaseFirestore.DocumentSnapshot>()
  const profileOf = async (uid: string) => {
    if (!profiles.has(uid)) profiles.set(uid, await db.doc(`users/${uid}`).get())
    return profiles.get(uid)!
  }

  // Zu alte Erinnerungen verwerfen, Rest pro Person sammeln
  type Item = { doc: FirebaseFirestore.QueryDocumentSnapshot; r: Reminder; pending: string[] }
  const items: Item[] = []
  for (const doc of due) {
    const r = doc.data() as Reminder
    if (now - (r.fireAt ?? now) > MAX_LATE) {
      await doc.ref.update(finish(r, members, now, { expired: true }))
      continue
    }
    items.push({ doc, r, pending: (r.pending ?? members).filter((u) => members.includes(u)) })
  }

  const delivered = new Map<string, Set<string>>() // Erinnerung -> Personen, die erledigt sind
  for (const uid of members) {
    const mine = items.filter((it) => it.pending.includes(uid)).sort((a, b) => (a.r.fireAt ?? 0) - (b.r.fireAt ?? 0))
    if (!mine.length) continue
    const profile = await profileOf(uid)
    const quietHours = profile.get('quietHours') as QuietHours | undefined
    if (isQuietNow(quietHours, new Date(now))) continue // nach der Nachtruhe nachholen
    for (const it of mine) {
      if (!delivered.has(it.doc.id)) delivered.set(it.doc.id, new Set())
      delivered.get(it.doc.id)!.add(uid)
    }
    const tokens = (profile.get('fcmTokens') as string[] | undefined) ?? []
    if (!tokens.length) continue

    // Eine einzelne Erinnerung wie gewohnt, mehrere (z. B. nach der Nachtruhe) als ein kurzer Gesamtbericht
    const tz = quietHours?.tz || 'Europe/Berlin'
    const clock = (ms: number) => new Intl.DateTimeFormat('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(ms))
    const late = mine.some((it) => now - (it.r.fireAt ?? now) > 15 * 60 * 1000)
    let title: string
    let body: string
    if (mine.length === 1) {
      const r = mine[0].r
      title = `⏰ ${r.title ?? 'Erinnerung'}`
      body = late ? `Verpasst um ${clock(r.fireAt ?? now)} Uhr (Nachtruhe)` : r.body || 'Erinnerung für den Haushalt'
    } else {
      title = late ? `⏰ ${mine.length} Erinnerungen während der Nachtruhe` : `⏰ ${mine.length} Erinnerungen`
      const lines = mine.map((it) => `${clock(it.r.fireAt ?? now)} ${it.r.title ?? 'Erinnerung'}${it.r.body ? ` (${it.r.body})` : ''}`)
      body = lines.length > 6 ? `${lines.slice(0, 6).join('\n')}\nund ${lines.length - 6} weitere` : lines.join('\n')
    }
    const result = await getMessaging().sendEachForMulticast({
      tokens,
      data: { title, body, url: '/#aufgaben' },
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

  for (const it of items) {
    const done = delivered.get(it.doc.id)
    if (!done) continue
    const still = it.pending.filter((u) => !done.has(u))
    await it.doc.ref.update(still.length ? { pending: still } : finish(it.r, members, now, { sentAt: now }))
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
