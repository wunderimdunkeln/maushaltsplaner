// Firebase-Admin mit den Zugangsdaten aus der Vercel-Umgebungsvariable FIREBASE_SERVICE_ACCOUNT (JSON)
export async function initAdmin() {
  const { cert, getApps, initializeApp } = await import('firebase-admin/app')
  if (getApps().length) return
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) throw new Error('Umgebungsvariable FIREBASE_SERVICE_ACCOUNT fehlt')
  const account = JSON.parse(raw.trim()) as Record<string, string>
  if (account.private_key) account.private_key = account.private_key.replace(/\\n/g, '\n')
  initializeApp({ credential: cert(account) })
}
