import type { VercelRequest } from '@vercel/node'

/** Wert ohne Leerzeichen/Zeilenumbrüche, ohne umschließende Anführungszeichen und ohne "Authorization:"/"Bearer"-Präfix */
function clean(raw: string) {
  return raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^authorization\s*:\s*/i, '')
    .replace(/^bearer\s+/i, '')
    .trim()
}

/**
 * Prüft, ob ein Zeitplan-Dienst (Vercel Cron, cron-job.org) mit dem richtigen CRON_SECRET aufruft.
 * Akzeptiert den Header "Authorization: Bearer <secret>" und verzeiht Leerzeichen, fehlendes "Bearer"
 * oder einen versehentlich mitkopierten Header-Namen.
 * Liefert null bei Erfolg, sonst eine Fehlerbeschreibung ohne das Secret selbst.
 */
export function checkCron(req: VercelRequest): string | null {
  const secret = clean(process.env.CRON_SECRET ?? '')
  if (!secret) return 'CRON_SECRET ist in Vercel nicht gesetzt (danach neu deployen).'
  const header = req.headers.authorization ?? ''
  if (!header) return 'Kein Authorization-Header angekommen. Bei cron-job.org unter "Advanced" → "Headers" eintragen: Key "Authorization", Value "Bearer <Secret>".'
  const sent = clean(header)
  if (sent !== secret) {
    return `Authorization-Header passt nicht zum CRON_SECRET (angekommen: ${sent.length} Zeichen, erwartet: ${secret.length} Zeichen).`
  }
  return null
}
