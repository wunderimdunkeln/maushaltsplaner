// Mustererkennung für unregelmäßige Aufgaben (wird von App und Server genutzt).
// Idee: Eine einmalige Aufgabe mit gleichem Titel (z. B. „Pfand wegbringen“) wird immer wieder angelegt und
// abgehakt. Aus den Abständen der Erledigungen schätzen wir, wann sie wieder dran sein könnte.

export type LogLike = { title: string; date: string; by?: string } // date: JJJJ-MM-TT
export type PatternState = { snoozeUntil?: string; never?: boolean; askedOn?: string }
export type Suggestion = { key: string; title: string; every: number; last: string; due: string; count: number; lastBy?: string }

/** Wer ist diesmal dran? Die Person(en), die es beim letzten Mal nicht erledigt haben. */
export const nextPeople = (sg: Suggestion, members: string[]) => {
  const others = members.filter((m) => m !== sg.lastBy)
  return others.length ? others : members
}

const DAY = 86_400_000
const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)

/** Schlüssel für einen Titel: klein, ohne Sonderzeichen (auch als Firestore-Feldname nutzbar) */
export const patternKey = (title: string) =>
  title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60)

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Üblicher Abstand in Tagen zwischen Erledigungen (mind. 3 verschiedene Tage, Abstände ungefähr gleich:
 * mind. 2/3 zwischen 0,5- und 1,6-fachem Median, Median 3 bis 120 Tage). Sonst null.
 */
export function typicalGap(dateList: string[]): number | null {
  const dates = [...new Set(dateList)].sort()
  if (dates.length < 3) return null
  const gaps = dates.slice(1).map((d, i) => Math.round((ms(d) - ms(dates[i])) / DAY))
  const every = Math.round(median(gaps))
  if (every < 3 || every > 120) return null
  const regular = gaps.filter((x) => x >= every * 0.5 && x <= every * 1.6).length
  return regular >= Math.ceil((gaps.length * 2) / 3) ? every : null
}

/** Abstand in Tagen als lesbarer Rhythmus: 7 → 1 Woche, 13–15 → 2 Wochen, 28–32 → 1 Monat … */
export function gapToRepeat(days: number): { every: number; unit: 'day' | 'week' | 'month' } {
  const months = Math.round(days / 30.4)
  if (months >= 1 && Math.abs(days - months * 30.4) <= Math.max(2, months * 2)) return { every: months, unit: 'month' }
  const weeks = Math.round(days / 7)
  if (weeks >= 1 && Math.abs(days - weeks * 7) <= (weeks >= 2 ? 1 : 0)) return { every: weeks, unit: 'week' }
  return { every: days, unit: 'day' }
}

/**
 * Vorschläge: Titel mit mindestens 3 Erledigungen an verschiedenen Tagen, deren Abstände ungefähr gleich sind
 * (mind. 2/3 der Abstände zwischen 0,5- und 1,6-fachem Median, Median 3 bis 120 Tage),
 * und deren nächster erwarteter Termin erreicht ist.
 * `skip`: Schlüssel, die gerade als offene oder wiederkehrende Aufgabe existieren.
 */
export function findSuggestions(
  log: LogLike[],
  today: string,
  skip: Set<string>,
  states: Record<string, PatternState> = {},
): Suggestion[] {
  const byKey = new Map<string, { title: string; dates: Set<string>; lastDate: string; lastBy?: string }>()
  for (const e of log) {
    const key = patternKey(e.title)
    if (!key || skip.has(key)) continue
    const g = byKey.get(key) ?? { title: e.title, dates: new Set<string>(), lastDate: '', lastBy: undefined as string | undefined }
    g.dates.add(e.date)
    if (e.date >= g.lastDate) {
      g.lastDate = e.date
      g.lastBy = e.by ?? g.lastBy
    }
    byKey.set(key, g)
  }
  const out: Suggestion[] = []
  for (const [key, g] of byKey) {
    const dates = [...g.dates].sort()
    const every = typicalGap(dates)
    if (!every) continue
    const last = dates[dates.length - 1]
    const due = iso(ms(last) + every * DAY)
    if (due > today) continue
    // Nicht ewig nachfragen: nach dem 2,5-fachen Abstand ohne Erledigung ist das Muster wohl vorbei
    if (ms(today) - ms(last) > every * 2.5 * DAY) continue
    const st = states[key]
    if (st?.never || (st?.snoozeUntil && st.snoozeUntil > today)) continue
    out.push({ key, title: g.title, every, last, due, count: dates.length, lastBy: g.lastBy })
  }
  return out.sort((a, b) => a.due.localeCompare(b.due))
}
