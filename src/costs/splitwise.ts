// Einlesen der CSV-Datei aus „Als Tabelle exportieren“ von Splitwise.
// Aufbau: Datum, Beschreibung, Kategorie, Kosten, Währung, danach eine Spalte je Person.
// Personenwerte: positiv = hat mehr bezahlt als ihr Anteil, negativ = schuldet ihren Anteil.
import { guessCategory, type CategoryId } from './money'

export type SplitwiseRow = {
  date: string
  title: string
  category: CategoryId
  amount: number // Cent
  currency: string
  isPayment: boolean
  /** Index der Person (Spalte), die bezahlt hat */
  payer: number
  /** Anteil je Person (Index) in Cent */
  shares: number[]
}

export type SplitwiseFile = {
  people: string[]
  rows: SplitwiseRow[]
  /** Zeilen, die nicht verstanden wurden (z. B. mehrere Zahler) */
  skipped: string[]
  /** Gesamtbilanz aus der letzten Zeile, je Person in Cent (zum Gegenprüfen) */
  total: number[] | null
}

function splitLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') quoted = true
    else if (c === sep) {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

/** "12.50", "-12,50", "1.234,56", "1,234.56" -> Cent */
function toCents(raw: string): number | null {
  let s = raw.replace(/\s|€/g, '')
  if (!s) return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(/,/g, '')
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  return Math.round(parseFloat(s) * 100)
}

/** "2026-01-06", "06.01.2026", "01/06/2026" -> JJJJ-MM-TT */
function toDate(raw: string): string | null {
  let m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = raw.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  return null
}

const PAYMENT = /^(zahlung|payment|pago|paiement|pagamento|betaling)$/i

const CATEGORY_MAP: [RegExp, CategoryId][] = [
  [/lebensmittel|groceries|supermarkt/i, 'groceries'],
  [/restaurant|essen|dining|bar|café|cafe|alkohol|liquor/i, 'restaurant'],
  [/miete|rent|strom|electric|gas|wasser|water|heiz|heat|tv|telefon|phone|internet|müll|trash|reinigung|cleaning|versicherung|insurance|nebenkosten|utilities|hypothek|mortgage/i, 'rent'],
  [/hotel|urlaub|flug|plane|reise|travel|unterkunft/i, 'travel'],
  [/bus|zug|train|auto|car|benzin|gas\/fuel|tank|parken|parking|taxi|fahrrad|bicycle|transport/i, 'transport'],
  [/möbel|furniture|haushalt|household|elektronik|electronics|wartung|maintenance|haustier|pets|haushaltsgeräte/i, 'household'],
  [/geschenk|gift/i, 'gifts'],
  [/film|movie|musik|music|spiel|game|sport|unterhaltung|entertainment|freizeit/i, 'leisure'],
]

function mapCategory(category: string, title: string): CategoryId {
  for (const [re, id] of CATEGORY_MAP) if (re.test(category)) return id
  return guessCategory(title)
}

export function parseSplitwise(text: string): SplitwiseFile {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  const headerLine = lines.find((l) => l.trim()) ?? ''
  const sep = (headerLine.match(/;/g)?.length ?? 0) > (headerLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const header = splitLine(headerLine, sep)
  if (header.length < 6) throw new Error('Das sieht nicht wie ein Splitwise-Export aus (zu wenige Spalten).')
  const people = header.slice(5).filter((p) => p)
  if (people.length < 2) throw new Error('In der Datei wurden keine Personen-Spalten gefunden.')

  const rows: SplitwiseRow[] = []
  const skipped: string[] = []
  let total: number[] | null = null

  for (const line of lines.slice(lines.indexOf(headerLine) + 1)) {
    if (!line.trim()) continue
    const cells = splitLine(line, sep)
    const [rawDate, rawTitle, rawCategory, rawCost, currency] = cells
    const values = people.map((_, i) => toCents(cells[5 + i] ?? '') ?? 0)
    const cost = toCents(rawCost ?? '')
    const date = toDate(rawDate ?? '')
    if (cost === null) {
      // Letzte Zeile „Gesamtbilanz“ / „Total balance“ hat keinen Betrag
      if (/gesamt|total|balance|bilanz/i.test(rawTitle ?? '')) total = values
      else skipped.push(line)
      continue
    }
    if (!date || cost <= 0) {
      skipped.push(line)
      continue
    }
    const positive = values.map((v, i) => [v, i]).filter(([v]) => v > 0)
    if (positive.length > 1) {
      skipped.push(`${rawDate} ${rawTitle}: mehrere Personen haben bezahlt`)
      continue
    }
    // Niemand im Plus: Ausgabe nur für die zahlende Person selbst, Zahler unbekannt -> nicht relevant für Salden
    if (positive.length === 0) {
      skipped.push(`${rawDate} ${rawTitle}: betrifft niemanden außer der zahlenden Person`)
      continue
    }
    const payer = positive[0][1]
    const shares = values.map((v, i) => (i === payer ? cost - v : -v))
    if (shares.some((s) => s < 0)) {
      skipped.push(`${rawDate} ${rawTitle}: Beträge passen nicht zusammen`)
      continue
    }
    rows.push({
      date,
      title: (rawTitle ?? '').trim() || 'Ohne Titel',
      category: mapCategory(rawCategory ?? '', rawTitle ?? ''),
      amount: cost,
      currency: (currency ?? '').trim() || 'EUR',
      isPayment: PAYMENT.test((rawCategory ?? '').trim()),
      payer,
      shares,
    })
  }
  return { people, rows, skipped, total }
}
