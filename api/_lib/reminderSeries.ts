// Wiederkehrende Erinnerungen (wird von App und Server genutzt).
// Eine Erinnerung ist entweder einmalig, wiederholt sich nach einer Regel (`repeat`)
// oder hat eine Liste weiterer Termine (`dates`, z. B. aus einem Abfuhrkalender).
// Nach dem Verschicken rückt sie auf den nächsten Termin vor, statt erledigt zu sein.

export type ReminderUnit = 'day' | 'week' | 'month' | 'year'
export type ReminderRepeat = { every: number; unit: ReminderUnit }
export type SeriesLike = {
  date: string
  time: string
  repeat?: ReminderRepeat | null
  dates?: string[] | null
  tz?: string | null
  /** Gewünschter Tag im Monat bei monatlich/jährlich (der 31. bleibt der 31., wo es ihn gibt) */
  anchorDay?: number | null
}

const DAY = 86_400_000
const pad = (n: number) => String(n).padStart(2, '0')
const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
const iso = (t: number) => {
  const d = new Date(t)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function addMonths(date: string, months: number, day: number) {
  const y = +date.slice(0, 4)
  const m = +date.slice(5, 7) - 1 + months
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return iso(Date.UTC(y, m, Math.min(day, last)))
}

/** Nächstes Datum nach der Regel. `anchorDay`: gewünschter Tag im Monat (damit der 31. nicht zum 28. wandert) */
export function addReminderRepeat(date: string, r: ReminderRepeat, anchorDay = +date.slice(8, 10)) {
  if (r.unit === 'day') return iso(ms(date) + r.every * DAY)
  if (r.unit === 'week') return iso(ms(date) + r.every * 7 * DAY)
  return addMonths(date, r.unit === 'month' ? r.every : r.every * 12, anchorDay)
}

/** Zeitpunkt (ms) für Datum + Uhrzeit in einer Zeitzone, z. B. Europe/Berlin (auch auf dem Server in UTC richtig) */
export function fireAtIn(date: string, time: string, tz = 'Europe/Berlin') {
  const [h, mi] = time.split(':').map(Number)
  const guess = ms(date) + (h * 60 + mi) * 60_000
  const offset = (t: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date(t))
        .map((x) => [x.type, x.value]),
    )
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(t / 60_000) * 60_000
  }
  const first = guess - offset(guess)
  return guess - offset(first)
}

/**
 * Nächster Termin einer Serie, der nach `afterMs` liegt (null = Serie zu Ende).
 * Liefert neues Datum, Zeitpunkt und die verbleibende Terminliste.
 */
export function nextOccurrence(r: SeriesLike, afterMs: number): { date: string; fireAt: number; dates: string[] } | null {
  const tz = r.tz || 'Europe/Berlin'
  const list = [...(r.dates ?? [])].sort()
  while (list.length) {
    const date = list.shift()!
    const fireAt = fireAtIn(date, r.time, tz)
    if (fireAt > afterMs) return { date, fireAt, dates: list }
  }
  if (!r.repeat) return null
  const anchorDay = r.anchorDay || +r.date.slice(8, 10)
  let date = r.date
  for (let i = 0; i < 5000; i++) {
    date = addReminderRepeat(date, r.repeat, anchorDay)
    const fireAt = fireAtIn(date, r.time, tz)
    if (fireAt > afterMs) return { date, fireAt, dates: [] }
  }
  return null
}

/**
 * Exakte Regel hinter einer Terminliste (mind. 3 Termine): gleicher Abstand in Tagen/Wochen,
 * oder gleicher Tag im Monat mit gleichem Monatsabstand. Sonst null (dann bleibt es eine Terminliste).
 */
export function detectRepeat(dateList: string[]): ReminderRepeat | null {
  const dates = [...new Set(dateList)].sort()
  if (dates.length < 3) return null
  const gaps = dates.slice(1).map((d, i) => Math.round((ms(d) - ms(dates[i])) / DAY))
  const day = dates[0].slice(8, 10)
  if (dates.every((d) => d.slice(8, 10) === day)) {
    const mon = (d: string) => +d.slice(0, 4) * 12 + +d.slice(5, 7)
    const mg = dates.slice(1).map((d, i) => mon(d) - mon(dates[i]))
    if (mg.every((g) => g === mg[0]) && mg[0] > 0) return mg[0] % 12 === 0 ? { every: mg[0] / 12, unit: 'year' } : { every: mg[0], unit: 'month' }
  }
  if (gaps.every((g) => g === gaps[0]) && gaps[0] > 0) {
    return gaps[0] % 7 === 0 ? { every: gaps[0] / 7, unit: 'week' } : { every: gaps[0], unit: 'day' }
  }
  return null
}

export function reminderRepeatLabel(r: ReminderRepeat) {
  if (r.every === 1) return { day: 'täglich', week: 'wöchentlich', month: 'monatlich', year: 'jährlich' }[r.unit]
  const names = { day: 'Tage', week: 'Wochen', month: 'Monate', year: 'Jahre' }
  return `alle ${r.every} ${names[r.unit]}`
}
