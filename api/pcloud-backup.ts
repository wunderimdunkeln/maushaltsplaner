import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'
import { backupHousehold } from './_lib/pcloud.js'

// Wöchentliche automatische Sicherung aller mit pCloud verbundenen Haushalte (Cron in vercel.json).
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET
  if (!secret) return res.status(500).json({ error: 'Umgebungsvariable CRON_SECRET fehlt' })
  if (req.headers.authorization !== `Bearer ${secret}`) return res.status(401).end()
  try {
    await initAdmin()
    const { getFirestore } = await import('firebase-admin/firestore')
    const db = getFirestore()
    const results: Record<string, string> = {}
    for (const doc of (await db.collection('secrets').get()).docs) {
      if (!doc.get('pcloud')) continue
      try {
        results[doc.id] = `${await backupHousehold(db, doc.id)} Einträge`
      } catch (e) {
        results[doc.id] = e instanceof Error ? e.message : String(e)
      }
    }
    return res.status(200).json(results)
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e) })
  }
}
