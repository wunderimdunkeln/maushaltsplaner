// Nachtruhe: pro Person in users/{uid}.quietHours = { enabled, from: 'HH:MM', to: 'HH:MM', tz }
// Fehlt die Angabe, gilt der Standard: an, 22:00–07:00, deutsche Zeit.
export type QuietHours = { enabled?: boolean; from?: string; to?: string; tz?: string }

const DEFAULT = { enabled: true, from: '22:00', to: '07:00', tz: 'Europe/Berlin' }

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function localMinutes(now: Date, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
    return h * 60 + m
  } catch {
    return localMinutes(now, DEFAULT.tz)
  }
}

/** true, wenn die Person gerade Nachtruhe hat (Ende ist exklusiv: bis 07:00 heißt ab 07:00 wieder Nachrichten). */
export function isQuietNow(q: QuietHours | undefined, now = new Date()): boolean {
  const cfg = { ...DEFAULT, ...(q ?? {}) }
  if (!cfg.enabled) return false
  const from = minutes(cfg.from)
  const to = minutes(cfg.to)
  if (from === to) return false
  const t = localMinutes(now, cfg.tz)
  return from < to ? t >= from && t < to : t >= from || t < to
}
