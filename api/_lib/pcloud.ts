import type { Firestore } from 'firebase-admin/firestore'
import { buildBackup } from './backup.js'

// pCloud-Anbindung (https://docs.pcloud.com). Braucht in Vercel PCLOUD_CLIENT_ID und PCLOUD_CLIENT_SECRET
// aus einer bei pCloud registrierten App. Der Zugangsschlüssel pro Haushalt liegt in secrets/{haushalt},
// das die Sicherheitsregeln für die App komplett sperren (nur der Server kommt dran).

export const FOLDER = '/Maushaltsplaner-Sicherungen'

export function credentials() {
  const id = process.env.PCLOUD_CLIENT_ID
  const secret = process.env.PCLOUD_CLIENT_SECRET
  if (!id || !secret) throw new Error('PCLOUD_CLIENT_ID und PCLOUD_CLIENT_SECRET fehlen in Vercel (Environment Variables)')
  return { id, secret }
}

type PcloudResult = { result: number; error?: string } & Record<string, unknown>

async function call(host: string, method: string, params: Record<string, string>, body?: FormData) {
  const url = `https://${host}/${method}?${new URLSearchParams(params)}`
  const r = await fetch(url, { method: body ? 'POST' : 'GET', body, signal: AbortSignal.timeout(50_000) })
  const data = (await r.json()) as PcloudResult
  if (data.result !== 0) throw new Error(`pCloud: ${data.error ?? `Fehler ${data.result}`}`)
  return data
}

/** Code aus der Anmeldung gegen einen dauerhaften Zugangsschlüssel tauschen */
export async function exchangeCode(host: string, code: string) {
  const { id, secret } = credentials()
  const data = await call(host, 'oauth2_token', { client_id: id, client_secret: secret, code })
  return String(data.access_token)
}

/** Datei in den Sicherungsordner legen (Ordner wird bei Bedarf angelegt) */
export async function upload(host: string, token: string, filename: string, content: string) {
  await call(host, 'createfolderifnotexists', { access_token: token, path: FOLDER })
  const form = new FormData()
  form.append('file', new Blob([content], { type: 'application/json' }), filename)
  await call(host, 'uploadfile', { access_token: token, path: FOLDER, filename, nopartial: '1', renameifexists: '1' }, form)
}

// Nur echte pCloud-Server zulassen (die Adresse kommt bei der Anmeldung als Parameter zurück)
export const isPcloudHost = (h: string) => /^e?api\.pcloud\.com$/.test(h)

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())

/** Sicherung eines Haushalts nach pCloud hochladen; merkt Zeitpunkt bzw. Fehler am Haushalt */
export async function backupHousehold(db: Firestore, hid: string) {
  const secret = await db.doc(`secrets/${hid}`).get()
  const pc = secret.get('pcloud') as { token: string; host: string } | undefined
  if (!pc) throw new Error('Nicht mit pCloud verbunden')
  try {
    const { json, count } = await buildBackup(db, hid)
    await upload(pc.host, pc.token, `maushaltsplaner-sicherung-${today()}.json`, json)
    await db.doc(`households/${hid}`).update({ 'pcloud.lastBackup': new Date().toISOString(), 'pcloud.lastError': null })
    return count
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 200)
    await db.doc(`households/${hid}`).update({ 'pcloud.lastError': msg })
    throw e
  }
}

