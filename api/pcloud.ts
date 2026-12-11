import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'
import { verifyUser } from './_lib/auth.js'
import { backupHousehold, encrypt, findHost } from './_lib/pcloud.js'

// pCloud verbinden, sofort sichern und trennen.
//   POST { action: 'connect', email, password } → Zugang prüfen, verschlüsselt speichern, erste Sicherung
//   POST { action: 'backup' }                   → jetzt sichern
//   POST { action: 'disconnect' }               → Zugangsdaten löschen
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  try {
    await initAdmin()
    const { getFirestore, FieldValue } = await import('firebase-admin/firestore')
    const db = getFirestore()
    const uid = await verifyUser(req.headers.authorization)
    const profile = await db.doc(`users/${uid}`).get()
    const hid = profile.get('householdId') as string | undefined
    const household = hid ? await db.doc(`households/${hid}`).get() : null
    if (!hid || !((household?.get('members') as string[] | undefined) ?? []).includes(uid)) return res.status(403).end()

    const { action, email, password } = (req.body ?? {}) as { action?: string; email?: string; password?: string }
    if (action === 'connect') {
      if (!email?.trim() || !password) return res.status(400).json({ error: 'Bitte E-Mail und Passwort eingeben.' })
      let host: string
      try {
        host = await findHost(email.trim(), password)
      } catch (e) {
        return res.status(400).json({ error: e instanceof Error ? e.message : String(e) })
      }
      await db.doc(`secrets/${hid}`).set({ pcloud: { email: email.trim(), password: encrypt(password), host } }, { merge: true })
      await db.doc(`households/${hid}`).update({
        pcloud: { connected: true, connectedBy: profile.get('displayName') ?? '', account: email.trim(), lastBackup: null, lastError: null },
      })
      const count = await backupHousehold(db, hid).catch(() => null)
      return res.status(200).json({ count })
    }
    if (action === 'backup') {
      const count = await backupHousehold(db, hid)
      return res.status(200).json({ count })
    }
    if (action === 'disconnect') {
      await db.doc(`secrets/${hid}`).set({ pcloud: FieldValue.delete() }, { merge: true })
      await db.doc(`households/${hid}`).update({ pcloud: FieldValue.delete() })
      return res.status(200).json({ ok: true })
    }
    return res.status(400).end()
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: (e instanceof Error ? e.message : String(e)).slice(0, 300) })
  }
}
