import { writeFileSync } from 'node:fs'

// Firebase-Admin mit den Zugangsdaten aus der Vercel-Umgebungsvariable FIREBASE_SERVICE_ACCOUNT (JSON).
//
// Die Zugangsdaten werden als Datei abgelegt und über GOOGLE_APPLICATION_CREDENTIALS bekannt gemacht
// ("Application Default Credentials"). Mit cert(...) würde Firebase-Admin intern veraltete Funktionen
// der Google-Anmeldebibliothek nutzen, was bei jedem Aufruf Warnungen ins Vercel-Log schreibt.
export async function initAdmin() {
  const { applicationDefault, getApps, initializeApp } = await import('firebase-admin/app')
  if (getApps().length) return
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT
  if (!raw) throw new Error('Umgebungsvariable FIREBASE_SERVICE_ACCOUNT fehlt (Vercel → Environment Variables, danach Redeploy)')
  let account: Record<string, string>
  try {
    account = JSON.parse(raw.trim())
  } catch {
    throw new Error(`FIREBASE_SERVICE_ACCOUNT ist kein gültiges JSON (Länge ${raw.length}, beginnt mit "${raw.trim().slice(0, 1)}")`)
  }
  if (account.private_key) account.private_key = account.private_key.replace(/\\n/g, '\n')
  // /tmp ist auf Vercel der einzige beschreibbare Ordner; nur für diese Funktion lesbar
  const file = '/tmp/firebase-service-account.json'
  writeFileSync(file, JSON.stringify(account), { mode: 0o600 })
  process.env.GOOGLE_APPLICATION_CREDENTIALS = file
  initializeApp({ credential: applicationDefault(), projectId: account.project_id })
}
