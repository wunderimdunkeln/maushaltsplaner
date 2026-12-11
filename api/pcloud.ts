import { randomBytes } from 'node:crypto'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'
import { verifyUser } from './_lib/auth.js'
import { backupHousehold, credentials, exchangeCode, isPcloudHost } from './_lib/pcloud.js'

// pCloud verbinden, sofort sichern und trennen.
//   POST { action: 'start' }      → Adresse der pCloud-Anmeldung
//   GET  ?code=…&state=…          → Rückkehr von pCloud: Schlüssel speichern, erste Sicherung
//   POST { action: 'backup' }     → jetzt sichern
//   POST { action: 'disconnect' } → Verbindung löschen

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    await initAdmin()
    const { getFirestore } = await import('firebase-admin/firestore')
    const db = getFirestore()
    const redirectUri = `https://${req.headers.host}/api/pcloud`

    // Rückkehr von der pCloud-Anmeldung
    if (req.method === 'GET') {
      const { code, state, hostname, error } = req.query as Record<string, string | undefined>
      if (error || !code || !state) return res.redirect(302, '/#haushalt')
      const stateRef = db.doc(`pcloudStates/${state}`)
      const s = await stateRef.get()
      await stateRef.delete()
      const hid = s.get('householdId') as string | undefined
      if (!hid || (s.get('expires') as number) < Date.now()) return res.status(400).send('Anmeldung abgelaufen, bitte nochmal verbinden.')
      const host = hostname && isPcloudHost(hostname) ? hostname : 'api.pcloud.com'
      const token = await exchangeCode(host, code)
      await db.doc(`secrets/${hid}`).set({ pcloud: { token, host } }, { merge: true })
      await db.doc(`households/${hid}`).update({
        pcloud: { connected: true, connectedBy: s.get('name') ?? '', lastBackup: null, lastError: null },
      })
      await backupHousehold(db, hid).catch(() => {})
      return res.redirect(302, '/#haushalt')
    }

    if (req.method !== 'POST') return res.status(405).end()
    const uid = await verifyUser(req.headers.authorization)
    const profile = await db.doc(`users/${uid}`).get()
    const hid = profile.get('householdId') as string | undefined
    const household = hid ? await db.doc(`households/${hid}`).get() : null
    if (!hid || !((household?.get('members') as string[] | undefined) ?? []).includes(uid)) return res.status(403).end()

    const { action } = (req.body ?? {}) as { action?: string }
    if (action === 'start') {
      const { id } = credentials()
      const state = randomBytes(16).toString('hex')
      await db.doc(`pcloudStates/${state}`).set({ householdId: hid, uid, name: profile.get('displayName') ?? '', expires: Date.now() + 15 * 60_000 })
      const url = `https://my.pcloud.com/oauth2/authorize?${new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: redirectUri, state })}`
      return res.status(200).json({ url })
    }
    if (action === 'backup') {
      const count = await backupHousehold(db, hid)
      return res.status(200).json({ count })
    }
    if (action === 'disconnect') {
      const { FieldValue } = await import('firebase-admin/firestore')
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
