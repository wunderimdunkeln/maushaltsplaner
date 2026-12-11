import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'
import { verifyUser } from './_lib/auth.js'

// Schreibt die Namen aller Haushaltsmitglieder aus ihren Profilen (users/{uid}.displayName)
// in households/{id}.memberNames – dieselbe Quelle, die auch die Benachrichtigungen nutzen.
// Nötig, weil die Sicherheitsregeln fremde Profile nicht lesbar machen.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  try {
    await initAdmin()
    const { getFirestore } = await import('firebase-admin/firestore')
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
