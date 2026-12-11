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
