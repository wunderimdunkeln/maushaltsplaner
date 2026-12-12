// Fixkosten: wiederkehrende Posten (Miete, Strom, …), nach festem Schlüssel aufgeteilt und Überweisungen zugeordnet.
// Beträge in Cent. Fixkosten sind ein Plan („wer überweist wie viel pro Monat“), sie verändern keine Salden.
import { splitEqual, splitPercent } from './money'

export type Interval = 'monthly' | 'quarterly' | 'yearly'
export const INTERVALS: { id: Interval; label: string; months: number }[] = [
  { id: 'monthly', label: 'Monatlich', months: 1 },
  { id: 'quarterly', label: 'Vierteljährlich', months: 3 },
  { id: 'yearly', label: 'Jährlich', months: 12 },
]

/** key = gemeinsamer Teilungsschlüssel, equal = zu gleichen Teilen, custom = eigene Prozente */
export type FixedSplit = 'key' | 'equal' | 'custom'

export type FixedItem = {
  id: string
  title: string
  icon: string
  amount: number
  interval: Interval
  split: FixedSplit
  percents?: Record<string, number>
  transferId?: string | null
}

export type Transfer = { id: string; name: string; to?: string }
/**
 * keyFrom: 'rent' (Standard) = Schlüssel der Miete gilt für alle Posten mit „Schlüssel“, 'own' = eigener Schlüssel,
 * 'salary' = aus den Gehältern (salaries, Cent pro Monat) auf volle Prozent errechnet
 */
export type KeyFrom = 'rent' | 'own' | 'salary'
export type FixedSettings = {
  key?: Record<string, number>
  keyFrom?: KeyFrom
  salaries?: Record<string, number>
  transfers?: Transfer[]
  /** Anteile je Überweisung auf volle Euro runden (Summe eher etwas über als unter dem Betrag) */
  roundEuros?: boolean
}

/** Beträge auf volle Euro runden: erst abrunden, dann bei den größten Resten aufrunden, bis der Gesamtbetrag erreicht ist */
export function roundToEuros(shares: Record<string, number>, total: number): Record<string, number> {
  const ids = Object.keys(shares)
  const out = Object.fromEntries(ids.map((u) => [u, Math.floor(shares[u] / 100) * 100]))
  const byLoss = [...ids].sort((a, b) => shares[b] - out[b] - (shares[a] - out[a]))
  let sum = ids.reduce((s, u) => s + out[u], 0)
  for (let i = 0; sum < total && ids.length > 0; i++) {
    out[byLoss[i % ids.length]] += 100
    sum += 100
  }
  return out
}

/** Schlüssel im Verhältnis der Gehälter, auf volle Prozent gerundet (Summe immer 100); null, wenn ein Gehalt fehlt */
export function salaryKey(members: string[], salaries: Record<string, number> | undefined): Record<string, number> | null {
  if (!salaries || members.length === 0) return null
  const values = members.map((m) => salaries[m] ?? 0)
  if (values.some((v) => !(v > 0))) return null
  const sum = values.reduce((a, b) => a + b, 0)
  const exact = values.map((v) => (v / sum) * 100)
  const out = exact.map(Math.floor)
  // Restprozente an die größten Nachkommareste verteilen
  const order = exact.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r || a.i - b.i)
  for (let k = 0; k < 100 - out.reduce((a, b) => a + b, 0); k++) out[order[k % order.length].i]++
  return Object.fromEntries(members.map((m, i) => [m, out[i]]))
}

/** Der Mietposten: Titel „Miete“ mit eigener Aufteilung (halbe-halbe oder eigene Prozente) */
export const rentItem = (items: FixedItem[]) =>
  items.find((i) => i.title.trim().toLowerCase() === 'miete' && i.split !== 'key')

/** Tatsächlich geltender Teilungsschlüssel und ob er von der Miete kommt */
export function resolveKey(items: FixedItem[], members: string[], settings: FixedSettings) {
  if (settings.keyFrom === 'salary') {
    const key = salaryKey(members, settings.salaries)
    if (key) return { key, source: 'salary' as const }
    return { key: effectiveKey(members, settings.key), source: 'own' as const }
  }
  const rent = rentItem(items)
  if (settings.keyFrom !== 'own' && rent) return { key: percentsOf(rent, members), source: 'rent' as const }
  return { key: effectiveKey(members, settings.key), source: 'own' as const }
}

export const FIXED_SUGGESTIONS = [
  { title: 'Miete', icon: '🏠' },
  { title: 'Nebenkosten', icon: '🧾' },
  { title: 'Lebensmittel', icon: '🛒' },
  { title: 'Strom', icon: '⚡' },
  { title: 'Gas', icon: '🔥' },
  { title: 'Internet', icon: '🌐' },
  { title: 'Rundfunkbeitrag', icon: '📺' },
  { title: 'Versicherung', icon: '🛡️' },
  { title: 'Streaming', icon: '🎬' },
]
export const FIXED_ICONS = ['🏠', '🧾', '🛒', '⚡', '🔥', '💧', '🌐', '📺', '🛡️', '🎬', '📱', '🚗', '🐾', '💶']

export const iconFor = (title: string) =>
  FIXED_SUGGESTIONS.find((s) => s.title.toLowerCase() === title.trim().toLowerCase())?.icon

export const monthly = (item: Pick<FixedItem, 'amount' | 'interval'>) =>
  Math.round(item.amount / (INTERVALS.find((i) => i.id === item.interval)?.months ?? 1))

/** Teilungsschlüssel in Prozent je Person; fehlt er, gilt halbe-halbe */
export function effectiveKey(members: string[], key?: Record<string, number>): Record<string, number> {
  const sum = members.reduce((s, m) => s + (key?.[m] ?? 0), 0)
  if (!key || Math.abs(sum - 100) > 0.01) return Object.fromEntries(members.map((m) => [m, 100 / members.length]))
  return Object.fromEntries(members.map((m) => [m, key[m] ?? 0]))
}

export function percentsOf(item: FixedItem, members: string[], key?: Record<string, number>) {
  if (item.split === 'equal') return Object.fromEntries(members.map((m) => [m, 100 / members.length]))
  if (item.split === 'custom' && item.percents) return effectiveKey(members, item.percents)
  return effectiveKey(members, key)
}

/** Monatlicher Anteil je Person in Cent */
export function monthlyShares(item: FixedItem, members: string[], key?: Record<string, number>) {
  const m = monthly(item)
  if (item.split === 'equal') return splitEqual(m, members)
  return splitPercent(m, percentsOf(item, members, key))
}

export const formatPercents = (p: Record<string, number>, members: string[]) =>
  members.map((m) => `${Math.round((p[m] ?? 0) * 10) / 10}`.replace('.', ',')).join(' / ')

export type TransferPlan = {
  transfer: Transfer | null
  items: FixedItem[]
  total: number
  perPerson: Record<string, number>
}

/** Posten nach Überweisungen gruppieren (Reihenfolge der Überweisungen, „ohne Überweisung“ zuletzt) */
export function plan(items: FixedItem[], members: string[], settings: FixedSettings): TransferPlan[] {
  const transfers = settings.transfers ?? []
  const groups: TransferPlan[] = [...transfers, null].map((t) => ({ transfer: t, items: [], total: 0, perPerson: {} }))
  for (const item of items) {
    const g = groups.find((x) => x.transfer?.id === item.transferId) ?? groups[groups.length - 1]
    g.items.push(item)
    g.total += monthly(item)
    for (const [uid, c] of Object.entries(monthlyShares(item, members, settings.key)))
      g.perPerson[uid] = (g.perPerson[uid] ?? 0) + c
  }
  if (settings.roundEuros) for (const g of groups) g.perPerson = roundToEuros(g.perPerson, g.total)
  return groups.filter((g) => g.transfer !== null || g.items.length > 0)
}
