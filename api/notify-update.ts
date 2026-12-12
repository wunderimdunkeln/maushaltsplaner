import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'
import { isQuietNow, type QuietHours } from './_lib/quiet.js'
import { verifyUser } from './_lib/auth.js'

// Neue App-Version: Sobald ein Gerät ein bereitliegendes Update entdeckt, ruft es diese Funktion auf.
// Sie vergleicht die Änderungsliste der live geschalteten Version mit dem, was schon gemeldet wurde,
// und schickt den anderen Haushaltsmitgliedern pro Version genau eine Push-Nachricht.

type Entry = { id: string; items: string[] }

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  try {
    await initAdmin()
    const { getFirestore, FieldValue } = await import('firebase-admin/firestore')
    const { getMessaging } = await import('firebase-admin/messaging')
    const uid = await verifyUser(req.headers.authorization)
    const db = getFirestore()

    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || String(req.headers.host ?? '')
    const r = await fetch(`https://${host}/changelog.json`, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!r.ok) return res.status(502).json({ error: `changelog.json: ${r.status}` })
    const changelog = ((await r.json()) as Entry[]).filter((e) => e && typeof e.id === 'string')

    // Einmalig pro Version: Merken, welche Einträge schon gemeldet wurden
    const ref = db.doc('appMeta/release')
    const fresh = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      const known: string[] = snap.exists ? ((snap.get('notifiedIds') as string[]) ?? []) : []
      const ids = changelog.map((e) => e.id)
      if (!snap.exists) {
        // Erster Aufruf überhaupt: alles Bisherige gilt als bekannt
        tx.set(ref, { notifiedIds: ids, updatedAt: FieldValue.serverTimestamp() })
        return []
      }
      const newEntries = changelog.filter((e) => !known.includes(e.id))
      if (newEntries.length) tx.update(ref, { notifiedIds: FieldValue.arrayUnion(...newEntries.map((e) => e.id)), updatedAt: FieldValue.serverTimestamp() })
      return newEntries
    })
    if (!fresh.length) return res.status(204).end()

    // Empfänger: die anderen Mitglieder im Haushalt der meldenden Person
    const me = await db.doc(`users/${uid}`).get()
    const hid = me.get('householdId') as string | undefined
    if (!hid) return res.status(200).json({ sent: 0 })
    const members: string[] = (await db.doc(`households/${hid}`).get()).get('members') ?? []
    const targets: { uid: string; token: string }[] = []
    for (const m of members.filter((x) => x !== uid)) {
      const snap = await db.doc(`users/${m}`).get()
      if (isQuietNow(snap.get('quietHours') as QuietHours | undefined)) continue // Nachtruhe
      for (const token of (snap.get('fcmTokens') as string[] | undefined) ?? []) targets.push({ uid: m, token })
    }
    if (!targets.length) return res.status(200).json({ sent: 0 })

    const items = fresh.flatMap((e) => e.items ?? []).map((s) => `• ${String(s).slice(0, 120)}`)
    const body = items.slice(0, 4).join('\n') + (items.length > 4 ? `\n… und ${items.length - 4} weitere` : '')
    const result = await getMessaging().sendEachForMulticast({
      tokens: targets.map((t) => t.token),
      data: {
        title: 'Neue Version vom Maushaltsplaner 🐭',
        body: `${body}\nIm Tab Haushalt auf „Jetzt aktualisieren“ tippen.`,
        url: '/#haushalt',
      },
      webpush: { headers: { Urgency: 'normal', TTL: '259200' } },
    })
    await Promise.all(
      result.responses.map((x, i) => {
        const code = x.error?.code ?? ''
        if (code.includes('registration-token-not-registered') || code.includes('invalid-argument')) {
          return db.doc(`users/${targets[i].uid}`).update({ fcmTokens: FieldValue.arrayRemove(targets[i].token) })
        }
      }),
    )
    return res.status(200).json({ sent: result.successCount })
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: (e instanceof Error ? e.message : String(e)).slice(0, 300) })
  }
}
