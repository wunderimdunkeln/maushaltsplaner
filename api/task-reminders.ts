import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'

// Tägliche Erinnerung an fällige Haushaltsaufgaben.
// Wird von Vercel einmal am Morgen aufgerufen (siehe "crons" in vercel.json).
// Vercel schickt dabei "Authorization: Bearer <CRON_SECRET>" mit, sonst darf niemand die Funktion auslösen.

type Task = { title?: string; due?: string | null; done?: boolean; assignMode?: string; assignee?: string | null }

// Heutiges Datum in deutscher Zeit, im Format JJJJ-MM-TT wie in den Aufgaben
const todayBerlin = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())

const list = (names: string[]) => {
  const shown = names.slice(0, 6).join(', ')
  return names.length > 6 ? `${shown} und ${names.length - 6} weitere` : shown
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET
  if (!secret) return res.status(500).json({ error: 'Umgebungsvariable CRON_SECRET fehlt (Vercel → Environment Variables)' })
  if (req.headers.authorization !== `Bearer ${secret}`) return res.status(401).end()
  try {
    await initAdmin()
    const { getFirestore, FieldValue } = await import('firebase-admin/firestore')
    const { getMessaging } = await import('firebase-admin/messaging')
    const db = getFirestore()
    const today = todayBerlin()

    let sent = 0
    const households = await db.collection('households').get()
    for (const household of households.docs) {
      const members: string[] = household.get('members') ?? []
      const due = (await household.ref.collection('tasks').where('due', '<=', today).get()).docs
        .map((d) => d.data() as Task)
        .filter((t) => !t.done && t.due)
      if (!due.length) continue

      for (const uid of members) {
        // Für mich: Aufgaben, bei denen ich dran bin, und alle, die "wer Zeit hat" erledigen kann
        const mine = due.filter((t) => t.assignee === uid || t.assignMode === 'anyone' || !t.assignee)
        if (!mine.length) continue
        const profile = await db.doc(`users/${uid}`).get()
        if (profile.get('taskReminders') === false) continue
        const tokens = (profile.get('fcmTokens') as string[] | undefined) ?? []
        if (!tokens.length) continue

        const overdue = mine.filter((t) => t.due! < today).length
        const title = mine.length === 1 ? `Heute dran: ${mine[0].title}` : `Heute ${mine.length} Aufgaben dran`
        const body = [
          mine.length > 1 ? list(mine.map((t) => t.title ?? '')) : '',
          overdue ? (overdue === 1 && mine.length === 1 ? 'Schon überfällig.' : `${overdue} davon überfällig.`) : '',
        ]
          .filter(Boolean)
          .join('\n')

        const result = await getMessaging().sendEachForMulticast({
          tokens,
          data: { title, body, url: '/#aufgaben' },
          webpush: { headers: { Urgency: 'normal', TTL: '43200' } },
        })
        sent += result.successCount
        // Abgelaufene Geräte-Tokens aufräumen
        await Promise.all(
          result.responses.map((r, i) => {
            const code = r.error?.code ?? ''
            if (code.includes('registration-token-not-registered') || code.includes('invalid-argument')) {
              return profile.ref.update({ fcmTokens: FieldValue.arrayRemove(tokens[i]) })
            }
          }),
        )
      }
    }
    return res.status(200).json({ today, households: households.size, sent })
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e) })
  }
}
