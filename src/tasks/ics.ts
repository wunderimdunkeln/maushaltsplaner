// Kalenderdateien (.ics) lesen, z. B. Abfuhrkalender der Müllabfuhr.
// Unterstützt einzelne Termine und einfache Wiederholungen (RRULE mit FREQ, INTERVAL, COUNT, UNTIL, BYDAY bei WEEKLY).

export type IcsEvent = {
  uid: string
  title: string
  /** JJJJ-MM-TT (lokales Datum) */
  date: string
  /** HH:MM, null bei ganztägigen Terminen */
  time: string | null
}

const pad = (n: number) => String(n).padStart(2, '0')
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function unfold(text: string) {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n')
}

const unescape = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim()

type Prop = { name: string; params: Record<string, string>; value: string }

function parseLine(line: string): Prop | null {
  const i = line.indexOf(':')
  if (i < 0) return null
  const [name, ...params] = line.slice(0, i).split(';')
  return {
    name: name.toUpperCase(),
    params: Object.fromEntries(params.map((p) => p.split('=') as [string, string]).map(([k, v]) => [k.toUpperCase(), v ?? ''])),
    value: line.slice(i + 1),
  }
}

/** DTSTART-Wert in ein lokales Datum umwandeln */
function parseDate(p: Prop): { d: Date; allDay: boolean } | null {
  const v = p.value.trim()
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/)
  if (!m) return null
  const [, y, mo, da, h, mi, , z] = m
  if (!h || p.params.VALUE === 'DATE') return { d: new Date(+y, +mo - 1, +da, 12), allDay: true }
  if (z) return { d: new Date(Date.UTC(+y, +mo - 1, +da, +h, +mi)), allDay: false }
  // Mit TZID oder ohne Zone: als Ortszeit lesen (für deutsche Kalender passend)
  return { d: new Date(+y, +mo - 1, +da, +h, +mi), allDay: false }
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

/** Termine einer Wiederholungsregel bis `until` erzeugen */
function expand(start: Date, rule: string, until: Date): Date[] {
  const r = Object.fromEntries(rule.split(';').map((x) => x.split('=') as [string, string]))
  const freq = r.FREQ
  const interval = Math.max(1, parseInt(r.INTERVAL ?? '1', 10) || 1)
  const count = r.COUNT ? parseInt(r.COUNT, 10) : Infinity
  const end = r.UNTIL ? parseDate({ name: '', params: {}, value: r.UNTIL })?.d ?? until : until
  const limit = end < until ? end : until
  const byDay = freq === 'WEEKLY' && r.BYDAY ? r.BYDAY.split(',').map((x) => WEEKDAYS.indexOf(x.slice(-2))) : null
  const out: Date[] = []
  let n = 0
  for (let i = 0; i < 2000 && n < count; i++) {
    if (byDay) {
      // Woche i: alle gewünschten Wochentage dieser Woche
      const weekStart = new Date(start)
      weekStart.setDate(start.getDate() - start.getDay() + i * 7 * interval)
      for (const wd of [...byDay].sort()) {
        const d = new Date(weekStart)
        d.setDate(weekStart.getDate() + wd)
        if (d < start) continue
        if (d > limit || n >= count) return out
        out.push(d)
        n++
      }
      continue
    }
    const d = new Date(start)
    if (freq === 'DAILY') d.setDate(start.getDate() + i * interval)
    else if (freq === 'WEEKLY') d.setDate(start.getDate() + i * 7 * interval)
    else if (freq === 'MONTHLY') d.setMonth(start.getMonth() + i * interval)
    else if (freq === 'YEARLY') d.setFullYear(start.getFullYear() + i * interval)
    else return [start]
    if (d > limit) break
    out.push(d)
    n++
  }
  return out
}

/** Alle Termine von heute bis `days` Tage in der Zukunft */
export function parseIcs(text: string, days = 400): IcsEvent[] {
  const lines = unfold(text)
  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const until = new Date(from)
  until.setDate(until.getDate() + days)
  const events: IcsEvent[] = []
  let cur: Prop[] | null = null
  for (const line of lines) {
    const t = line.trim()
    if (t === 'BEGIN:VEVENT') cur = []
    else if (t === 'END:VEVENT' && cur) {
      const get = (n: string) => cur!.find((p) => p.name === n)
      const start = get('DTSTART') && parseDate(get('DTSTART')!)
      const title = unescape(get('SUMMARY')?.value ?? '') || 'Termin'
      const uid = get('UID')?.value.trim() || `${title}`
      const exdates = new Set(
        cur.filter((p) => p.name === 'EXDATE').flatMap((p) => p.value.split(',').map((v) => parseDate({ ...p, value: v })?.d)).filter(Boolean).map((d) => isoDate(d!)),
      )
      if (start) {
        const rrule = get('RRULE')?.value
        const dates = rrule ? expand(start.d, rrule, until) : [start.d]
        for (const d of dates) {
          const date = isoDate(d)
          if (exdates.has(date)) continue
          const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
          if (day < from || day > until) continue
          events.push({ uid, title, date, time: start.allDay ? null : `${pad(d.getHours())}:${pad(d.getMinutes())}` })
        }
      }
      cur = null
    } else if (cur) {
      const p = parseLine(line)
      if (p) cur.push(p)
    }
  }
  return events.sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')))
}
