// Mengenangaben in Zutaten umrechnen, z. B. "200 g Mehl" bei doppelter Menge → "400 g Mehl".
// Umgerechnet wird nur die Zahl am Anfang einer Zutat (auch "1/2", "½", "1,5", "2-3", "1 1/2").

const FRACTIONS: Record<string, number> = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 }
const NICE: [number, string][] = [
  [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'],
]

// Eine Zahl: "1 1/2", "1/2", "1½", "½", "1,5", "1.5", "2"
export const NUM = String.raw`(?:\d+\s+\d+/\d+|\d+/\d+|\d+\s*[½⅓⅔¼¾⅛]|[½⅓⅔¼¾⅛]|\d+(?:[.,]\d+)?)`
const LEADING = new RegExp(String.raw`^(\s*(?:ca\.\s*|etwa\s*)?)(${NUM})(?:\s*(-|–|bis)\s*(${NUM}))?`, 'i')

export function parseNum(s: string): number {
  s = s.trim()
  let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/)
  if (m) return +m[1] + +m[2] / +m[3]
  m = s.match(/^(\d+)\/(\d+)$/)
  if (m) return +m[1] / +m[2]
  m = s.match(/^(\d*)\s*([½⅓⅔¼¾⅛])$/)
  if (m) return (m[1] ? +m[1] : 0) + FRACTIONS[m[2]]
  return parseFloat(s.replace(',', '.'))
}

/** Zahl lesbar ausgeben: kleine Werte als Bruch (½, ¼ …), sonst sinnvoll gerundet mit Komma */
export function formatNum(n: number): string {
  if (n <= 0) return '0'
  const whole = Math.floor(n)
  const rest = n - whole
  if (n < 10) {
    if (rest < 0.05) return String(whole)
    if (rest > 0.95) return String(whole + 1)
    const nice = NICE.find(([v]) => Math.abs(rest - v) < 0.04)
    if (nice) return whole ? `${whole}${nice[1]}` : nice[1]
    return String(Math.round(n * 10) / 10).replace('.', ',')
  }
  if (n < 100) return String(Math.round(n))
  // Große Mengen (z. B. Gramm) auf 5er runden
  return String(Math.round(n / 5) * 5)
}

/** Eine Zutat mit dem Faktor umrechnen. Zutaten ohne Zahl am Anfang bleiben unverändert. */
export function scaleIngredient(text: string, factor: number): string {
  if (factor === 1) return text
  const m = text.match(LEADING)
  if (!m) return text
  const [all, prefix, a, sep, b] = m
  const scaled = formatNum(parseNum(a) * factor) + (b ? `${sep === 'bis' ? ' bis ' : sep}${formatNum(parseNum(b) * factor)}` : '')
  return prefix + scaled + text.slice(all.length)
}

/** Portionenzahl aus dem Rezept lesen ("4", "4 Portionen", "für 2 Personen"), sonst null */
export function baseServings(servings: string): number | null {
  const m = servings.match(/\d+/)
  const n = m ? parseInt(m[0], 10) : NaN
  return n > 0 && n < 100 ? n : null
}
