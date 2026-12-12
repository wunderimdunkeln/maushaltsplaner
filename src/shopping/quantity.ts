// Mengen bei Einkaufsartikeln: "200 g Mehl" → Menge "200 g", Artikel "Mehl".
// So bleibt der Artikelname gleich (Kategorie, Laufweg und Vorschläge funktionieren weiter),
// egal ob die Menge von Hand eingetippt oder aus einem Rezept übernommen wurde.
import { NUM, formatNum, parseNum } from '../recipes/scale'

const UNITS = [
  'kg', 'g', 'gramm', 'mg', 'l', 'liter', 'ml', 'cl', 'dl',
  'el', 'tl', 'esslöffel', 'teelöffel', 'msp', 'messerspitze', 'prise', 'prisen',
  'stück', 'stk', 'st', 'x', 'pck', 'pk', 'päckchen', 'packung', 'packungen', 'pkg',
  'dose', 'dosen', 'becher', 'bund', 'bünde', 'zehe', 'zehen', 'scheibe', 'scheiben',
  'flasche', 'flaschen', 'glas', 'gläser', 'tasse', 'tassen', 'beutel', 'netz', 'kiste', 'kasten',
  'tüte', 'tüten', 'rolle', 'rollen', 'kopf', 'köpfe', 'stange', 'stangen', 'tafel', 'tafeln',
]
// Längere Einheiten zuerst, damit "ml" nicht als "m" + "l" endet
const UNIT = UNITS.sort((a, b) => b.length - a.length).join('|')
const QTY = new RegExp(String.raw`^\s*((?:ca\.\s*|etwa\s*)?${NUM}(?:\s*(?:-|–|bis)\s*${NUM})?)\s*(?:(${UNIT})\.?(?![\p{L}]))?\s*`, 'iu')

/** Menge vom Anfang abtrennen. Ohne erkennbare Menge bleibt der Text unverändert. */
export function splitQuantity(text: string): { name: string; qty: string } {
  const t = text.trim()
  const m = t.match(QTY)
  if (!m) return { name: t, qty: '' }
  const name = t.slice(m[0].length).replace(/^(?:von\s+)/i, '').trim()
  // Nur eine Zahl ohne Artikel (z. B. "7up" oder "4") nicht zerlegen
  if (!name || /^\d/.test(t) && /^[\p{L}]/u.test(t.slice(m[1].length)) && !m[2]) return { name: t, qty: '' }
  const unit = m[2] && m[2].toLowerCase() === 'x' ? '×' : m[2] ? ` ${m[2]}` : ''
  const qty = (m[1].replace(/\s+/g, ' ') + unit).trim()
  return { name, qty }
}

/** Zwei Mengen zusammenfassen: gleiche Einheit wird addiert, sonst "200 g + 1 Pck". */
export function mergeQuantity(a: string | undefined, b: string | undefined): string {
  if (!a) return b ?? ''
  if (!b) return a
  const pa = single(a)
  const pb = single(b)
  if (pa && pb && pa.unit.toLowerCase() === pb.unit.toLowerCase()) {
    return `${formatNum(pa.n + pb.n)}${pa.unit ? ` ${pa.unit}` : ''}`
  }
  return `${a} + ${b}`
}

function single(q: string): { n: number; unit: string } | null {
  const m = q.match(new RegExp(String.raw`^(${NUM})\s*(\p{L}*)\.?$`, 'u'))
  if (!m) return null
  const n = parseNum(m[1])
  return Number.isFinite(n) ? { n, unit: m[2] } : null
}
