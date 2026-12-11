import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'
import { buildBackup } from './backup.js'

// pCloud-Sicherung über WebDAV (https://help.pcloud.com/article/webdav).
// Anmeldung mit pCloud-E-Mail und -Passwort; je nach Rechenzentrum EU oder USA.
// Die Zugangsdaten liegen verschlüsselt in secrets/{haushalt}. Für diesen Bereich gibt es
// keine Sicherheitsregel, die App kann ihn also nicht lesen, nur der Server.
// Der Schlüssel wird aus CRON_SECRET abgeleitet: Ändert sich CRON_SECRET, muss man neu verbinden.

export const FOLDER = 'Maushaltsplaner-Sicherungen'
const HOSTS = ['ewebdav.pcloud.com', 'webdav.pcloud.com']

function key() {
  const secret = process.env.CRON_SECRET
  if (!secret) throw new Error('Umgebungsvariable CRON_SECRET fehlt')
  return createHash('sha256').update(`pcloud:${secret}`).digest()
}
export function encrypt(text: string) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.')
}
export function decrypt(blob: string) {
  const [iv, tag, data] = blob.split('.').map((s) => Buffer.from(s, 'base64'))
  const d = createDecipheriv('aes-256-gcm', key(), iv)
  d.setAuthTag(tag)
  return Buffer.concat([d.update(data), d.final()]).toString('utf8')
}

type Login = { email: string; password: string; host: string }
const auth = (l: Login) => `Basic ${Buffer.from(`${l.email}:${l.password}`).toString('base64')}`

async function dav(l: Login, method: string, path: string, body?: string, headers: Record<string, string> = {}) {
  return fetch(`https://${l.host}/${path}`, {
    method,
    body,
    headers: { Authorization: auth(l), ...headers },
    signal: AbortSignal.timeout(50_000),
  })
}

/** Prüft die Anmeldedaten und findet das passende Rechenzentrum (EU oder USA) */
export async function findHost(email: string, password: string): Promise<string> {
  for (const host of HOSTS) {
    try {
      const r = await dav({ email, password, host }, 'PROPFIND', '', undefined, { Depth: '0' })
      if (r.status === 207 || r.ok) return host
    } catch {
      // Rechenzentrum nicht erreichbar: das andere versuchen
    }
  }
  throw new Error(
    'pCloud hat die Anmeldung abgelehnt. Stimmen E-Mail und Passwort? Bei aktivierter Zwei-Faktor-Anmeldung funktioniert WebDAV leider nicht.',
  )
}

/** Datei in den Sicherungsordner legen (Ordner wird bei Bedarf angelegt) */
async function upload(l: Login, filename: string, content: string) {
  const mk = await dav(l, 'MKCOL', `${FOLDER}/`)
  if (!mk.ok && mk.status !== 405) throw new Error(`pCloud: Ordner anlegen fehlgeschlagen (${mk.status})`)
  const put = await dav(l, 'PUT', `${FOLDER}/${encodeURIComponent(filename)}`, content, { 'Content-Type': 'application/json' })
  if (!put.ok) throw new Error(`pCloud: Hochladen fehlgeschlagen (${put.status})`)
}

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())

/** Sicherung eines Haushalts nach pCloud hochladen; merkt Zeitpunkt bzw. Fehler am Haushalt */
export async function backupHousehold(db: Firestore, hid: string) {
  const secret = await db.doc(`secrets/${hid}`).get()
  const pc = secret.get('pcloud') as { email: string; password: string; host: string } | undefined
  if (!pc) throw new Error('Nicht mit pCloud verbunden')
  try {
    const { json, count } = await buildBackup(db, hid)
    await upload({ email: pc.email, password: decrypt(pc.password), host: pc.host }, `maushaltsplaner-sicherung-${today()}.json`, json)
    await db.doc(`households/${hid}`).update({ 'pcloud.lastBackup': new Date().toISOString(), 'pcloud.lastError': null })
    return count
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 200)
    await db.doc(`households/${hid}`).update({ 'pcloud.lastError': msg })
    throw e
  }
}
