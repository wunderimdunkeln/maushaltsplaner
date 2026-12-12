// Rezeptmengen in übliche Packungsgrößen umrechnen: 400 g Mehl → 1 × 1 kg.
// Die Größen sind typische Supermarkt-Packungen in Deutschland (Näherungswerte).
import { NUM, parseNum } from '../recipes/scale'

type Base = 'g' | 'ml' | 'stk'
type Pack = { size: number; base: Base }

// Stichwort → Packungsgröße. Das längste passende Stichwort gewinnt.
const PACKS: Record<string, Pack> = {
  mehl: { size: 1000, base: 'g' },
  zucker: { size: 1000, base: 'g' },
  puderzucker: { size: 250, base: 'g' },
  'brauner zucker': { size: 500, base: 'g' },
  vanillezucker: { size: 8, base: 'g' },
  speisestärke: { size: 400, base: 'g' },
  stärke: { size: 400, base: 'g' },
  backpulver: { size: 15, base: 'g' },
  trockenhefe: { size: 7, base: 'g' },
  salz: { size: 500, base: 'g' },
  milch: { size: 1000, base: 'ml' },
  kokosmilch: { size: 400, base: 'ml' },
  hafermilch: { size: 1000, base: 'ml' },
  sahne: { size: 200, base: 'ml' },
  schlagsahne: { size: 200, base: 'ml' },
  kochsahne: { size: 200, base: 'ml' },
  butter: { size: 250, base: 'g' },
  butterschmalz: { size: 250, base: 'g' },
  erdnussbutter: { size: 350, base: 'g' },
  margarine: { size: 500, base: 'g' },
  quark: { size: 500, base: 'g' },
  magerquark: { size: 500, base: 'g' },
  joghurt: { size: 500, base: 'g' },
  'griechischer joghurt': { size: 400, base: 'g' },
  skyr: { size: 450, base: 'g' },
  schmand: { size: 200, base: 'g' },
  'saure sahne': { size: 200, base: 'g' },
  'crème fraîche': { size: 200, base: 'g' },
  'creme fraiche': { size: 200, base: 'g' },
  frischkäse: { size: 200, base: 'g' },
  mascarpone: { size: 250, base: 'g' },
  ricotta: { size: 250, base: 'g' },
  mozzarella: { size: 125, base: 'g' },
  feta: { size: 200, base: 'g' },
  'hirtenkäse': { size: 200, base: 'g' },
  halloumi: { size: 225, base: 'g' },
  parmesan: { size: 100, base: 'g' },
  'geriebener käse': { size: 200, base: 'g' },
  reibekäse: { size: 200, base: 'g' },
  gouda: { size: 400, base: 'g' },
  eier: { size: 6, base: 'stk' },
  ei: { size: 6, base: 'stk' },
  nudeln: { size: 500, base: 'g' },
  spaghetti: { size: 500, base: 'g' },
  penne: { size: 500, base: 'g' },
  fusilli: { size: 500, base: 'g' },
  tagliatelle: { size: 500, base: 'g' },
  lasagneplatten: { size: 250, base: 'g' },
  reis: { size: 1000, base: 'g' },
  basmatireis: { size: 1000, base: 'g' },
  risottoreis: { size: 500, base: 'g' },
  couscous: { size: 500, base: 'g' },
  bulgur: { size: 500, base: 'g' },
  quinoa: { size: 400, base: 'g' },
  haferflocken: { size: 500, base: 'g' },
  linsen: { size: 500, base: 'g' },
  'rote linsen': { size: 500, base: 'g' },
  kichererbsen: { size: 400, base: 'g' },
  'kidneybohnen': { size: 400, base: 'g' },
  'weiße bohnen': { size: 400, base: 'g' },
  mais: { size: 285, base: 'g' },
  'passierte tomaten': { size: 500, base: 'g' },
  'gehackte tomaten': { size: 400, base: 'g' },
  'stückige tomaten': { size: 400, base: 'g' },
  'geschälte tomaten': { size: 400, base: 'g' },
  tomatenmark: { size: 200, base: 'g' },
  hackfleisch: { size: 500, base: 'g' },
  hack: { size: 500, base: 'g' },
  rinderhack: { size: 500, base: 'g' },
  hähnchenbrust: { size: 400, base: 'g' },
  hähnchenbrustfilet: { size: 400, base: 'g' },
  speck: { size: 125, base: 'g' },
  speckwürfel: { size: 125, base: 'g' },
  bacon: { size: 100, base: 'g' },
  schinken: { size: 100, base: 'g' },
  kochschinken: { size: 100, base: 'g' },
  lachs: { size: 250, base: 'g' },
  lachsfilet: { size: 250, base: 'g' },
  tofu: { size: 200, base: 'g' },
  olivenöl: { size: 750, base: 'ml' },
  rapsöl: { size: 1000, base: 'ml' },
  sonnenblumenöl: { size: 1000, base: 'ml' },
  öl: { size: 750, base: 'ml' },
  essig: { size: 500, base: 'ml' },
  balsamico: { size: 500, base: 'ml' },
  sojasauce: { size: 250, base: 'ml' },
  sojasoße: { size: 250, base: 'ml' },
  gemüsebrühe: { size: 1000, base: 'ml' },
  honig: { size: 500, base: 'g' },
  ahornsirup: { size: 250, base: 'ml' },
  schokolade: { size: 100, base: 'g' },
  zartbitterschokolade: { size: 100, base: 'g' },
  kakao: { size: 250, base: 'g' },
  'gemahlene mandeln': { size: 200, base: 'g' },
  mandeln: { size: 200, base: 'g' },
  haselnüsse: { size: 200, base: 'g' },
  walnüsse: { size: 200, base: 'g' },
  rosinen: { size: 250, base: 'g' },
  'tk-erbsen': { size: 750, base: 'g' },
  erbsen: { size: 750, base: 'g' },
  blätterteig: { size: 275, base: 'g' },
  'saure gurken': { size: 670, base: 'g' },
  rucola: { size: 125, base: 'g' },
  spinat: { size: 450, base: 'g' },
  champignons: { size: 400, base: 'g' },
}

const KEYS = Object.keys(PACKS).sort((a, b) => b.length - a.length)

// Einheit → Faktor auf die Grundeinheit (EL/TL grob für Pulver und Flüssigkeiten)
const UNIT: Record<string, { base: Base; f: number }> = {
  g: { base: 'g', f: 1 }, gramm: { base: 'g', f: 1 }, kg: { base: 'g', f: 1000 }, mg: { base: 'g', f: 0.001 },
  ml: { base: 'ml', f: 1 }, cl: { base: 'ml', f: 10 }, dl: { base: 'ml', f: 100 }, l: { base: 'ml', f: 1000 }, liter: { base: 'ml', f: 1000 },
  el: { base: 'g', f: 15 }, esslöffel: { base: 'g', f: 15 }, tl: { base: 'g', f: 5 }, teelöffel: { base: 'g', f: 5 },
  '': { base: 'stk', f: 1 }, stück: { base: 'stk', f: 1 }, stk: { base: 'stk', f: 1 }, st: { base: 'stk', f: 1 },
}

// Diese Stichworte dürfen auch am Ende zusammengesetzter Wörter stehen ("Weizenmehl", "Sesamöl")
const SUFFIX_OK = new Set(['mehl', 'zucker', 'milch', 'sahne', 'reis', 'öl', 'hack', 'käse', 'nudeln', 'linsen', 'joghurt'])
const isLetter = (c: string | undefined) => !!c && /\p{L}/u.test(c)

function findPack(name: string): Pack | null {
  const text = ` ${name.toLowerCase()} `
  for (const k of KEYS) {
    const i = text.indexOf(k)
    if (i < 0) continue
    if (isLetter(text[i - 1]) && !SUFFIX_OK.has(k)) continue
    // Kurze Stichworte nur als ganzes Wort ("Ei", nicht "Eis")
    if (k.length <= 3 && isLetter(text[i + k.length])) continue
    return PACKS[k]
  }
  return null
}

/** Benötigte Menge in der Grundeinheit, z. B. "400 g" → 400 g, "2-3" → 3 Stück. */
function amount(need: string): { n: number; base: Base; spoon: boolean } | null {
  const m = need.trim().match(new RegExp(String.raw`^(?:ca\.\s*|etwa\s*)?(${NUM})(?:\s*(?:-|–|bis)\s*(${NUM}))?\s*(\p{L}*)\.?$`, 'iu'))
  if (!m) return null
  const unit = UNIT[m[3].toLowerCase()]
  if (!unit) return null
  const n = parseNum(m[2] ?? m[1]) * unit.f
  const spoon = /^(el|tl|esslöffel|teelöffel)$/i.test(m[3])
  return Number.isFinite(n) && n > 0 ? { n, base: unit.base, spoon } : null
}

function sizeLabel(p: Pack) {
  if (p.base === 'stk') return `${p.size}er`
  if (p.size >= 1000) return `${String(p.size / 1000).replace('.', ',')} ${p.base === 'g' ? 'kg' : 'l'}`
  return `${p.size} ${p.base}`
}

/**
 * Packungsempfehlung für eine Rezeptmenge, z. B. ("Mehl", "400 g") → "1 × 1 kg".
 * null, wenn es keine übliche Packung gibt oder die Einheit nicht passt (z. B. "1 Prise Salz").
 */
export function packSuggestion(name: string, need: string): string | null {
  const pack = findPack(name)
  if (!pack || !need) return null
  const a = amount(need)
  if (!a) return null
  let count: number
  if (a.base === pack.base) count = Math.ceil(a.n / pack.size - 0.02)
  // Löffel bei Flüssigkeiten: 1 EL ≈ 15 ml
  else if (a.spoon && pack.base === 'ml') count = Math.ceil(a.n / pack.size - 0.02)
  // "2 Mozzarella": Stückzahl = Anzahl Packungen
  else if (a.base === 'stk') count = Math.ceil(a.n)
  else return null
  count = Math.max(1, count)
  return `${count} × ${sizeLabel(pack)}`
}
