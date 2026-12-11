// Rechenlogik der Kostenteilung. Alle Beträge in Cent (ganze Zahlen), damit nichts krumm wird.

export type Shares = Record<string, number> // uid -> Anteil in Cent

export type Expense = {
  id: string
  /** 'expense' = Ausgabe, 'settlement' = Ausgleichszahlung von paidBy an die Person in shares */
  kind: 'expense' | 'settlement'
  title: string
  amount: number
  paidBy: string
  shares: Shares
  category?: string
  splitMode?: SplitMode
  date: string // JJJJ-MM-TT
  createdBy?: string
  /** Ausgabengruppe; fehlt bei älteren Einträgen = Gruppe "Allgemein" */
  groupId?: string
}

export type ExpenseGroup = { id: string; name: string; icon: string }
export const GENERAL_GROUP: ExpenseGroup = { id: 'general', name: 'Allgemein', icon: '🏠' }
export const groupIdOf = (e: Expense) => e.groupId ?? GENERAL_GROUP.id
export const GROUP_ICONS = ['🏠', '✈️', '🎉', '🚗', '🍽️', '🎁', '🐾', '👶', '🏋️', '🎄', '💼', '📦']

export type SplitMode = 'equal' | 'percent' | 'exact'

/** "12,50" / "12.5" / "1.234,56" -> 1250 Cent; null bei ungültiger Eingabe */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/\s|€/g, '')
  if (!s) return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null
  return Math.round(parseFloat(s) * 100)
}

/** Cent als Eingabetext: 1250 -> "12,50" */
export const amountToInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
export const formatEuro = (cents: number) => euro.format(cents / 100)

/** Betrag gleichmäßig verteilen; übrige Cent bekommen die ersten Personen */
export function splitEqual(amount: number, uids: string[]): Shares {
  const shares: Shares = {}
  if (uids.length === 0) return shares
  const base = Math.floor(amount / uids.length)
  let rest = amount - base * uids.length
  for (const uid of uids) {
    shares[uid] = base + (rest > 0 ? 1 : 0)
    if (rest > 0) rest--
  }
  return shares
}

/** Nach Prozent verteilen (Prozente müssen 100 ergeben); Rundungsrest geht an die größte Position */
export function splitPercent(amount: number, percents: Record<string, number>): Shares {
  const shares: Shares = {}
  const uids = Object.keys(percents).filter((u) => percents[u] > 0)
  let sum = 0
  for (const uid of uids) {
    shares[uid] = Math.round((amount * percents[uid]) / 100)
    sum += shares[uid]
  }
  if (uids.length && sum !== amount) {
    const biggest = uids.reduce((a, b) => (percents[b] > percents[a] ? b : a))
    shares[biggest] += amount - sum
  }
  return shares
}

/** Saldo je Person: positiv = bekommt Geld, negativ = schuldet Geld */
export function balances(expenses: Expense[], members: string[]): Record<string, number> {
  const net: Record<string, number> = Object.fromEntries(members.map((m) => [m, 0]))
  for (const e of expenses) {
    net[e.paidBy] = (net[e.paidBy] ?? 0) + e.amount
    for (const [uid, share] of Object.entries(e.shares)) net[uid] = (net[uid] ?? 0) - share
  }
  return net
}

export type Transfer = { from: string; to: string; amount: number }

/** Möglichst wenige Überweisungen, damit alle bei 0 landen */
export function settleUp(net: Record<string, number>): Transfer[] {
  const debtors = Object.entries(net).filter(([, v]) => v < 0).map(([u, v]) => ({ u, v: -v }))
  const creditors = Object.entries(net).filter(([, v]) => v > 0).map(([u, v]) => ({ u, v }))
  debtors.sort((a, b) => b.v - a.v)
  creditors.sort((a, b) => b.v - a.v)
  const out: Transfer[] = []
  let i = 0
  let j = 0
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].v, creditors[j].v)
    if (amount > 0) out.push({ from: debtors[i].u, to: creditors[j].u, amount })
    debtors[i].v -= amount
    creditors[j].v -= amount
    if (debtors[i].v === 0) i++
    if (creditors[j].v === 0) j++
  }
  return out
}

export const CATEGORIES = [
  { id: 'groceries', label: 'Lebensmittel', icon: '🛒' },
  { id: 'household', label: 'Haushalt', icon: '🧽' },
  { id: 'rent', label: 'Miete & Nebenkosten', icon: '🏠' },
  { id: 'restaurant', label: 'Essen gehen', icon: '🍽️' },
  { id: 'transport', label: 'Unterwegs', icon: '🚗' },
  { id: 'leisure', label: 'Freizeit', icon: '🎉' },
  { id: 'travel', label: 'Urlaub', icon: '✈️' },
  { id: 'gifts', label: 'Geschenke', icon: '🎁' },
  { id: 'other', label: 'Sonstiges', icon: '💶' },
] as const
export type CategoryId = (typeof CATEGORIES)[number]['id']
export const categoryOf = (id?: string) => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1]

/** Einfache Vermutung der Kategorie anhand des Titels */
export function guessCategory(title: string): CategoryId {
  const t = title.toLowerCase()
  const rules: [CategoryId, RegExp][] = [
    ['household', /ikea|haushalt|putz|baumarkt|möbel|obi|hornbach|jysk|lampe|teppich|matratze/],
    ['groceries', /rewe|edeka|aldi|lidl|penny|netto|kaufland|einkauf|supermarkt|bäcker|markt|dm\b|rossmann/],
    ['rent', /miete|strom|gas|wasser|internet|nebenkosten|gez|rundfunk|versicherung|handy/],
    ['restaurant', /restaurant|essen|pizza|sushi|döner|lieferando|café|cafe|bar\b|kneipe|burger/],
    ['transport', /tank|benzin|diesel|bahn|db\b|ticket|parken|taxi|uber|auto|bus/],
    ['travel', /urlaub|hotel|flug|airbnb|ferien|reise/],
    ['leisure', /kino|konzert|netflix|spotify|disney|museum|sport|eintritt/],
    ['gifts', /geschenk|geburtstag/],
  ]
  return rules.find(([, re]) => re.test(t))?.[0] ?? 'other'
}

export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
