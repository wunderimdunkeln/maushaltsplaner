// „Was kann ich kochen?“: Rezepte danach ordnen, wie viel von dem, was man zu Hause hat, sie brauchen
// und wie wenig noch fehlt.
import { splitQuantity } from '../shopping/quantity'

export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()

/** Einfache Grundform: "Tomaten" → "tomat", "Eier" → "ei", "Zwiebeln" → "zwiebel" */
export function stem(word: string) {
  const w = norm(word)
  for (const end of ['en', 'er', 'n', 'e', 's']) if (w.length - end.length >= 3 && w.endsWith(end)) return w.slice(0, -end.length)
  return w
}

/** Zutatenname aus einer Rezeptzeile: "200 g Tomaten, gewürfelt (aus der Dose)" → "Tomaten" */
export function ingredientName(line: string) {
  return splitQuantity(line)
    .name.replace(/\(.*?\)/g, ' ')
    .split(/,|;|\boder\b|\bzum\b|\bfür\b|\bnach\b/i)[0]
    .replace(/\s+/g, ' ')
    .trim()
}

/** Hat man fast immer da, zählt deshalb nicht als „fehlt“ */
export const STAPLES = ['salz', 'pfeffer', 'wasser', 'ol', 'olivenol', 'zucker', 'mehl', 'essig', 'butter', 'gewurz', 'muskat', 'paprikapulver']

// Oberbegriffe: "Nudeln" zu Hause passt auch zu "Spaghetti" im Rezept
const SYNONYMS: Record<string, string[]> = {
  nudel: ['spaghetti', 'penne', 'fusilli', 'tagliatelle', 'pasta', 'makkaroni', 'maccheroni', 'farfalle', 'linguine', 'rigatoni', 'lasagne'],
  pasta: ['nudel', 'spaghetti', 'penne', 'fusilli', 'tagliatelle', 'makkaroni', 'farfalle', 'linguine', 'rigatoni'],
  hackfleisch: ['hack', 'gehackte'],
  hack: ['hackfleisch', 'gehackte'],
  sahn: ['schlagsahne', 'kochsahne', 'cremefine', 'rahm'],
  reis: ['basmati', 'jasmin'],
  paprika: ['spitzpaprika'],
  hahnchen: ['huhn', 'hahnchenbrust', 'hahnchenschenkel', 'putenbrust'],
}

const SYN = new Map(Object.entries(SYNONYMS).map(([k, v]) => [stem(k), v]))

const matches = (ingredient: string, term: string): boolean => {
  const alts = SYN.get(stem(term))
  if (alts?.some((a) => matchOne(ingredient, a))) return true
  return matchOne(ingredient, term)
}

const matchOne = (ingredient: string, term: string) => {
  const s = stem(term)
  if (s.length < 2) return false
  const text = norm(ingredient)
  // Längere Begriffe auch in zusammengesetzten Wörtern ("Kirschtomaten" passt zu "Tomate"),
  // kurze nur am Wortanfang ("Ei" passt zu "Eigelb", aber nicht zu "Weißwein")
  if (s.length >= 4) return text.includes(s)
  return text.split(/[^a-z]+/).some((w) => w && (w.startsWith(s) || stem(w) === s))
}
const isStaple = (ingredient: string) => STAPLES.some((s) => norm(ingredient).split(/[^a-z]+/).some((w) => w === s || stem(w) === stem(s)))

export type Match<R> = { recipe: R; have: string[]; missing: string[]; missingLines: string[] }

/** Rezepte, die mindestens eine der vorhandenen Zutaten brauchen, mit dem, was noch fehlt */
export function matchRecipes<R extends { ingredients: string[] }>(recipes: R[], have: string[], staplesAtHome = true): Match<R>[] {
  if (have.length === 0) return []
  const out: Match<R>[] = []
  for (const recipe of recipes) {
    const used = new Set<string>()
    const missing: string[] = []
    const missingLines: string[] = []
    for (const line of recipe.ingredients) {
      const name = ingredientName(line)
      if (!name) continue
      const hit = have.find((h) => matches(name, h))
      if (hit) used.add(hit)
      else if (!(staplesAtHome && isStaple(name))) {
        missing.push(name)
        missingLines.push(line)
      }
    }
    if (used.size > 0) out.push({ recipe, have: [...used], missing, missingLines })
  }
  // Zuerst: am wenigsten fehlt, dann: am meisten von dem Vorhandenen verbraucht
  return out.sort((a, b) => a.missing.length - b.missing.length || b.have.length - a.have.length)
}

/** Vorschläge beim Tippen: häufige Zutaten aus allen Rezepten */
export function ingredientSuggestions(recipes: { ingredients: string[] }[]) {
  const count = new Map<string, { name: string; n: number }>()
  for (const r of recipes)
    for (const line of r.ingredients) {
      const name = ingredientName(line)
      if (name.length < 3 || name.split(' ').length > 3 || isStaple(name)) continue
      const key = stem(name)
      const prev = count.get(key)
      count.set(key, { name: prev?.name ?? name, n: (prev?.n ?? 0) + 1 })
    }
  return [...count.values()].sort((a, b) => b.n - a.n).map((x) => x.name)
}
