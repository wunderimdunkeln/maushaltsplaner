import type { VercelRequest, VercelResponse } from '@vercel/node'
// Firebase-Admin wird erst im Handler geladen, damit Ladefehler als lesbare Meldung zurückkommen
let getFirestore: typeof import('firebase-admin/firestore').getFirestore
let FieldValue: typeof import('firebase-admin/firestore').FieldValue
let getMessaging: typeof import('firebase-admin/messaging').getMessaging

// Zugangsdaten kommen aus der Vercel-Umgebungsvariable FIREBASE_SERVICE_ACCOUNT (JSON)
async function initAdmin() {
  const { cert, getApps, initializeApp } = await import('firebase-admin/app')
  ;({ getFirestore, FieldValue } = await import('firebase-admin/firestore'))
  ;({ getMessaging } = await import('firebase-admin/messaging'))
  if (getApps().length) return
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) throw new Error('Umgebungsvariable FIREBASE_SERVICE_ACCOUNT fehlt (Vercel → Environment Variables, danach Redeploy)')
  let account: Record<string, string>
  try {
    account = JSON.parse(raw.trim())
  } catch {
    throw new Error(`FIREBASE_SERVICE_ACCOUNT ist kein gültiges JSON (Länge ${raw.length}, beginnt mit "${raw.trim().slice(0, 1)}")`)
  }
  if (account.private_key) account.private_key = account.private_key.replace(/\\n/g, '\n')
  initializeApp({ credential: cert(account) })
}

// Anmelde-Token über die Firebase-Auth-REST-API prüfen (vermeidet firebase-admin/auth,
// das auf Vercel wegen eines ESM-Problems in jwks-rsa/jose nicht lädt)
const WEB_API_KEY = 'AIzaSyB51sF81vJjR4EPQJjcXCFEtYJUdqxNSII'
async function verifyUser(idToken: string): Promise<string> {
  if (!idToken) throw new Error('Nicht angemeldet')
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  })
  const data = (await r.json()) as { users?: { localId: string }[] }
  const uid = data.users?.[0]?.localId
  if (!r.ok || !uid) throw new Error('Anmeldung ungültig')
  return uid
}

// Nur den Vornamen zeigen; bei einer E-Mail-Adresse den Teil vor dem @ (bis zum ersten Punkt)
function firstName(raw: string) {
  const base = raw.includes('@') ? raw.split('@')[0].split(/[._+-]/)[0] : raw.trim().split(/\s+/)[0]
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Jemand'
}

const list = (names: string[]) => {
  const shown = names.slice(0, 6).join(', ')
  return names.length > 6 ? `${shown} und ${names.length - 6} weitere` : shown
}
const count = (n: number) => (n === 1 ? '1 Artikel' : `${n} Artikel`)

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  try {
    await initAdmin()
    const idToken = (req.headers.authorization ?? '').replace(/^Bearer /, '')
    const uid = await verifyUser(idToken)

    const { householdId, added = [], checked = [], test = false } = req.body as {
      householdId: string
      added?: string[]
      checked?: string[]
      test?: boolean
    }
    const db = getFirestore()

    // Test: an die eigenen Geräte senden und Details zurückgeben
    if (test) {
      const me = await db.doc(`users/${uid}`).get()
      const tokens = (me.get('fcmTokens') as string[] | undefined) ?? []
      if (!tokens.length) return res.status(200).json({ tokens: 0, sent: 0, errors: ['Kein Gerät registriert'] })
      const r = await getMessaging().sendEachForMulticast({
        tokens,
        data: { title: 'Test vom Maushaltsplaner', body: 'Benachrichtigungen funktionieren 🐭', url: '/' },
        webpush: { headers: { Urgency: 'high', TTL: '600' } },
      })
      return res.status(200).json({
        tokens: tokens.length,
        sent: r.successCount,
        errors: r.responses.filter((x) => x.error).map((x) => `${x.error!.code}: ${x.error!.message}`),
      })
    }
    const clean = (a: unknown[]) => a.filter((x): x is string => typeof x === 'string').map((s) => s.slice(0, 80)).slice(0, 50)
    const addedNames = clean(added)
    const checkedNames = clean(checked)
    if (!householdId || (addedNames.length === 0 && checkedNames.length === 0)) return res.status(204).end()

    const household = await db.doc(`households/${householdId}`).get()
    const members: string[] = household.get('members') ?? []
    if (!members.includes(uid)) return res.status(403).end()

    const sender = await db.doc(`users/${uid}`).get()
    const who = firstName((sender.get('displayName') as string) ?? '')

    let title: string
    let body: string
    if (addedNames.length && checkedNames.length) {
      title = `${who} hat die Einkaufsliste aktualisiert`
      body = `Neu: ${list(addedNames)}\nAbgehakt: ${list(checkedNames)}`
    } else if (addedNames.length) {
      title = `${who} hat ${count(addedNames.length)} hinzugefügt`
      body = list(addedNames)
    } else {
      title = `${who} hat ${count(checkedNames.length)} abgehakt`
      body = list(checkedNames)
    }

    // Alle Geräte der anderen Haushaltsmitglieder
    const others = members.filter((m) => m !== uid)
    const targets: { uid: string; token: string }[] = []
    for (const m of others) {
      const snap = await db.doc(`users/${m}`).get()
      for (const token of (snap.get('fcmTokens') as string[] | undefined) ?? []) targets.push({ uid: m, token })
    }
    if (targets.length === 0) return res.status(200).json({ sent: 0 })

    const result = await getMessaging().sendEachForMulticast({
      tokens: targets.map((t) => t.token),
      data: { title, body, url: '/' },
      webpush: { headers: { Urgency: 'high', TTL: '86400' } },
    })

    // Abgelaufene Geräte-Tokens aufräumen
    await Promise.all(
      result.responses.map((r, i) => {
        const code = r.error?.code ?? ''
        if (code.includes('registration-token-not-registered') || code.includes('invalid-argument')) {
          return db.doc(`users/${targets[i].uid}`).update({ fcmTokens: FieldValue.arrayRemove(targets[i].token) })
        }
      }),
    )
    return res.status(200).json({ sent: result.successCount })
  } catch (e) {
    console.error(e)
    const msg = `${e instanceof Error ? e.message : String(e)} (Node ${process.version})`
    return res.status(500).json({ error: msg.slice(0, 300) })
  }
}
