// Liest ein Rezept aus einer Webseite: zuerst schema.org/Recipe (JSON-LD), sonst Open-Graph-Daten.

export type ParsedRecipe = {
  title: string
  imageUrl: string
  description: string
  ingredients: string[]
  steps: string[]
  servings: string
  totalTime: string
  categories: string[]
  sourceUrl: string
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü',
  Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', frac12: '½', frac14: '¼', frac34: '¾', deg: '°',
  ndash: '–', mdash: '—', hellip: '…', eacute: 'é', egrave: 'è', ccedil: 'ç',
}

export function decode(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+\d*);/gi, (m, n) => ENTITIES[n] ?? m)
}

const clean = (v: unknown): string =>
  typeof v === 'string' ? decode(decode(v).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim() : ''

function asArray<T>(v: T | T[] | undefined | null): T[] {
  return v == null ? [] : Array.isArray(v) ? v : [v]
}

function isRecipe(node: Record<string, unknown>) {
  return asArray(node['@type'] as string | string[]).some((t) => String(t).toLowerCase() === 'recipe')
}

function findRecipe(data: unknown): Record<string, unknown> | null {
  for (const node of asArray(data as unknown)) {
    if (!node || typeof node !== 'object') continue
    const obj = node as Record<string, unknown>
    if (isRecipe(obj)) return obj
    const nested = findRecipe(obj['@graph']) ?? findRecipe(obj.mainEntity)
    if (nested) return nested
  }
  return null
}

function imageOf(v: unknown): string {
  const first = asArray(v as unknown)[0]
  if (typeof first === 'string') return first
  if (first && typeof first === 'object') return String((first as Record<string, unknown>).url ?? '')
  return ''
}

function stepsOf(v: unknown): string[] {
  const out: string[] = []
  for (const s of asArray(v as unknown)) {
    if (typeof s === 'string') {
      // Manche Seiten liefern alles als einen Text: an Zeilenumbrüchen trennen
      out.push(...decode(s).split(/\r?\n|<br\s*\/?>/i).map(clean).filter(Boolean))
    } else if (s && typeof s === 'object') {
      const o = s as Record<string, unknown>
      if (o.itemListElement) out.push(...stepsOf(o.itemListElement))
      else out.push(clean(o.text ?? o.name))
    }
  }
  return out.filter(Boolean)
}

function duration(iso: unknown): string {
  if (typeof iso !== 'string') return ''
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/)
  if (!m) return ''
  const mins = (+(m[1] ?? 0)) * 1440 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0)
  if (!mins) return ''
  return mins >= 60 ? `${Math.floor(mins / 60)} Std.${mins % 60 ? ` ${mins % 60} Min.` : ''}` : `${mins} Min.`
}

function meta(html: string, prop: string): string {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, 'i')
  const m = html.match(re)
  return m ? decode(m[1] ?? m[2] ?? '') : ''
}

export function parseRecipe(html: string, url: string): ParsedRecipe {
  let recipe: Record<string, unknown> | null = null
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      recipe = findRecipe(JSON.parse(m[1].trim()))
    } catch {
      // ungültiges JSON-LD ignorieren
    }
    if (recipe) break
  }

  const abs = (u: string) => {
    try {
      return u ? new URL(u, url).toString() : ''
    } catch {
      return ''
    }
  }

  if (!recipe) {
    return {
      title: meta(html, 'og:title') || clean(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]),
      imageUrl: abs(meta(html, 'og:image')),
      description: meta(html, 'og:description'),
      ingredients: [],
      steps: [],
      servings: '',
      totalTime: '',
      categories: [],
      sourceUrl: url,
    }
  }

  const yieldVal = asArray(recipe.recipeYield as unknown)[0]
  return {
    title: clean(recipe.name) || meta(html, 'og:title'),
    imageUrl: abs(imageOf(recipe.image) || meta(html, 'og:image')),
    description: clean(recipe.description),
    ingredients: asArray(recipe.recipeIngredient as unknown).map(clean).filter(Boolean),
    steps: stepsOf(recipe.recipeInstructions),
    servings: yieldVal == null ? '' : clean(String(yieldVal)),
    totalTime: duration(recipe.totalTime) || duration(recipe.cookTime) || duration(recipe.prepTime),
    categories: asArray(recipe.recipeCategory as unknown).map(clean).filter(Boolean).slice(0, 3),
    sourceUrl: url,
  }
}
