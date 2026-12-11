import type { VercelRequest, VercelResponse } from '@vercel/node'
import { verifyUser } from './_lib/auth.js'

// Schreibt die Namen aller Haushaltsmitglieder aus ihren Profilen (users/{uid}.displayName)
// in households/{id}.memberNames – dieselbe Quelle, die auch die Benachrichtigungen nutzen.
// Nötig, weil die Sicherheitsregeln fremde Profile nicht lesbar machen.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  try {
    const { cert, getApps, initializeApp } = await import('firebase-admin/app')
    const { getFirestore } = await import('firebase-admin/firestore')
    if (!getApps().length) {
      const raw = process.env.FIREBASE_SERVICE_ACCOUNT
      if (!raw) throw new Error('Umgebungsvariable FIREBASE_SERVICE_ACCOUNT fehlt')
      const account = JSON.parse(raw.trim()) as Record<string, string>
      if (account.private_key) account.private_key = account.private_key.replace(/\\n/g, '\n')
      initializeApp({ credential: cert(account) })
    }
    const uid = await verifyUser(req.headers.authorization)
    const { householdId } = (req.body ?? {}) as { householdId?: string }
    if (!householdId) return res.status(400).end()

    const db = getFirestore()
    const ref = db.doc(`households/${householdId}`)
    const household = await ref.get()
    const members: string[] = household.get('members') ?? []
    if (!members.includes(uid)) return res.status(403).end()

    const current = (household.get('memberNames') as Record<string, string> | undefined) ?? {}
    const names: Record<string, string> = {}
    const profiles = await db.getAll(...members.map((m) => db.doc(`users/${m}`)))
    for (const p of profiles) {
      const n = p.get('displayName')
      if (typeof n === 'string' && n.trim()) names[p.id] = n.trim().slice(0, 80)
    }
    const changed = Object.entries(names).filter(([m, n]) => current[m] !== n)
    if (changed.length) await ref.update(Object.fromEntries(changed.map(([m, n]) => [`memberNames.${m}`, n])))
    return res.status(200).json({ names })
  } catch (e) {
    return res.status(500).send(e instanceof Error ? e.message : String(e))
  }
}
