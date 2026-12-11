// Anmelde-Token über die Firebase-Auth-REST-API prüfen (vermeidet firebase-admin/auth,
// das auf Vercel wegen eines ESM-Problems in jwks-rsa/jose nicht lädt)
const WEB_API_KEY = 'AIzaSyB51sF81vJjR4EPQJjcXCFEtYJUdqxNSII'

export async function verifyUser(authHeader: string | undefined): Promise<string> {
  const idToken = (authHeader ?? '').replace(/^Bearer /, '')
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

const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/maushaltsplaner/databases/(default)/documents'

/**
 * Wie verifyUser, lässt aber nur Mitglieder eines Haushalts durch.
 * Liest Profil und Haushalt mit dem Token der Person selbst, die Sicherheitsregeln
 * entscheiden also mit: Wer nicht Mitglied ist, bekommt den Haushalt gar nicht zu sehen.
 */
export async function verifyMember(authHeader: string | undefined): Promise<string> {
  const uid = await verifyUser(authHeader)
  const headers = { Authorization: authHeader! }
  const profile = await fetch(`${FIRESTORE}/users/${uid}`, { headers })
  const householdId = profile.ok
    ? ((await profile.json()) as { fields?: { householdId?: { stringValue?: string } } }).fields?.householdId?.stringValue
    : undefined
  if (!householdId) throw new HttpError(403, 'Nur für Mitglieder eines Haushalts.')
  const household = await fetch(`${FIRESTORE}/households/${encodeURIComponent(householdId)}`, { headers })
  if (!household.ok) throw new HttpError(403, 'Nur für Mitglieder eines Haushalts.')
  return uid
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
