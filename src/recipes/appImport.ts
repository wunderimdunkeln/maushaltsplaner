// Importiert Rezepte aus Export-Dateien anderer Rezept-Apps.
// Unterstützt: Paprika (.paprikarecipes/.paprikarecipe), Mela (.melarecipes/.melarecipe),
// Crouton (.crumb bzw. ZIP), Recipe Keeper (ZIP mit recipes.html), schema.org-JSON/HTML
// (z. B. Mealie, Tandoor, RecipeSage, Nextcloud Cookbook) und reinen Text (.txt).

import { gunzipSync, strFromU8, unzipSync } from 'fflate'
import { parseRecipe } from '../../api/_lib/recipe-parser'
import { shrinkBase64, shrinkImage } from './images'
import { parseRecipeText } from './textParser'
import { emptyDraft, type RecipeDraft } from './types'

type Obj = Record<string, unknown>
type Files = Record<string, Uint8Array>

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const lines = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map(str).filter(Boolean)
    : str(v)
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
const cats = (v: unknown): string[] =>
  (Array.isArray(v) ? v : str(v).split(','))
    .map((c) => (typeof c === 'object' && c ? str((c as Obj).name) : str(c)))
    .filter(Boolean)
    .slice(0, 5)
const minutes = (v: unknown) => {
  const n = Number(v)
  if (!n) return ''
  return n >= 60 ? `${Math.floor(n / 60)} Std.${n % 60 ? ` ${n % 60} Min.` : ''}` : `${n} Min.`
}
const isGzip = (b: Uint8Array) => b[0] === 0x1f && b[1] === 0x8b
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b

function draft(fields: Partial<RecipeDraft>): RecipeDraft {
  return { ...emptyDraft(), ...fields }
}

// ---------- einzelne Formate ----------

async function fromPaprika(o: Obj): Promise<RecipeDraft> {
  const image = (await shrinkBase64(o.photo_data)) || str(o.image_url)
  return draft({
    title: str(o.name),
    description: str(o.description),
    ingredients: lines(o.ingredients),
    steps: lines(o.directions),
    servings: str(o.servings),
    totalTime: str(o.total_time) || str(o.cook_time) || str(o.prep_time),
    categories: cats(o.categories),
    sourceUrl: str(o.source_url),
    notes: str(o.notes),
    imageUrl: image,
  })
}

async function fromMela(o: Obj): Promise<RecipeDraft> {
  const images = Array.isArray(o.images) ? o.images : []
  return draft({
    title: str(o.title),
    description: str(o.text),
    // Mela markiert Zwischenüberschriften mit "#"
    ingredients: lines(o.ingredients).map((l) => (l.startsWith('#') ? `${l.replace(/^#+\s*/, '')}:` : l)),
    steps: lines(o.instructions).map((l) => l.replace(/^#+\s*/, '')),
    servings: str(o.yield),
    totalTime: str(o.totalTime) || str(o.cookTime) || str(o.prepTime),
    categories: cats(o.categories),
    sourceUrl: str(o.link),
    notes: str(o.notes),
    imageUrl: await shrinkBase64(images[0]),
  })
}

const CROUTON_UNITS: Record<string, string> = {
  GRAMS: 'g', KGS: 'kg', MILLS: 'ml', LITRES: 'l', TEASPOON: 'TL', TABLESPOON: 'EL', CUP: 'Tasse',
  PINCH: 'Prise', CAN: 'Dose', BUNCH: 'Bund', PACKET: 'Pck.', OUNCE: 'oz', POUND: 'lb', FLUID_OUNCE: 'fl oz',
  ITEM: '', RECIPE: '',
}

async function fromCrouton(o: Obj): Promise<RecipeDraft> {
  const ingredients = (Array.isArray(o.ingredients) ? (o.ingredients as Obj[]) : [])
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .map((i) => {
      const name = str((i.ingredient as Obj | undefined)?.name)
      const q = (i.quantity as Obj | undefined) ?? {}
      const amount = q.amount ? String(q.amount).replace('.', ',') : ''
      const type = str(q.quantityType)
      const unit = type in CROUTON_UNITS ? CROUTON_UNITS[type] : type.toLowerCase()
      return [amount, unit, name].filter(Boolean).join(' ')
    })
    .filter(Boolean)
  const steps = (Array.isArray(o.steps) ? (o.steps as Obj[]) : [])
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .map((s) => (s.isSection ? `${str(s.step)}:` : str(s.step)))
    .filter(Boolean)
  const images = Array.isArray(o.images) ? o.images : []
  const total = Number(o.duration ?? 0) + Number(o.cookingDuration ?? 0)
  return draft({
    title: str(o.name),
    ingredients,
    steps,
    servings: str(o.serves),
    totalTime: minutes(total),
    categories: cats(o.tags),
    sourceUrl: str(o.webLink),
    notes: str(o.notes),
    imageUrl: await shrinkBase64(images[0]),
  })
}

/** schema.org/Recipe als JSON (über den vorhandenen Link-Import-Parser) */
function fromSchema(o: Obj): RecipeDraft {
  const r = parseRecipe(`<script type="application/ld+json">${JSON.stringify(o)}</script>`, 'https://import.local/')
  return draft({ ...r, sourceUrl: str(o.url) })
}

async function fromJson(o: unknown): Promise<RecipeDraft[]> {
  if (Array.isArray(o)) return (await Promise.all(o.map(fromJson))).flat()
  if (!o || typeof o !== 'object') return []
  const obj = o as Obj
  if ('directions' in obj || 'photo_data' in obj || ('name' in obj && 'source_url' in obj)) return [await fromPaprika(obj)]
  if ('instructions' in obj && 'title' in obj && !('@type' in obj)) return [await fromMela(obj)]
  if ('serves' in obj || ('steps' in obj && Array.isArray(obj.steps) && 'uuid' in obj)) return [await fromCrouton(obj)]
  if ('@type' in obj || '@graph' in obj || 'recipeIngredient' in obj) {
    const items = Array.isArray(obj['@graph']) ? (obj['@graph'] as Obj[]) : [obj]
    return items.filter((i) => JSON.stringify(i['@type'] ?? '').toLowerCase().includes('recipe') || 'recipeIngredient' in i).map(fromSchema)
  }
  // Sammlungen wie { recipes: [...] }
  for (const key of ['recipes', 'items', 'data']) if (Array.isArray(obj[key])) return fromJson(obj[key])
  return []
}

// ---------- HTML (Recipe Keeper, gespeicherte Webseiten) ----------

function textLines(el: Element | null): string[] {
  if (!el) return []
  const parts = el.querySelectorAll('p, li, div > span')
  const list = parts.length ? Array.from(parts).map((p) => p.textContent ?? '') : (el.textContent ?? '').split('\n')
  return list.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

async function fromHtml(html: string, files: Files = {}): Promise<RecipeDraft[]> {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const containers = Array.from(doc.querySelectorAll('[itemtype*="Recipe" i], .recipe-details'))
  if (containers.length) {
    const out: RecipeDraft[] = []
    for (const c of containers) {
      if (c.parentElement?.closest('[itemtype*="Recipe" i], .recipe-details')) continue
      const prop = (name: string) => c.querySelector(`[itemprop="${name}"]`)
      const val = (name: string) => {
        const el = prop(name)
        return (el?.getAttribute('content') ?? el?.textContent ?? '').replace(/\s+/g, ' ').trim()
      }
      const ingEls = c.querySelectorAll('[itemprop="recipeIngredient"], [itemprop="ingredients"]')
      const ingredients =
        ingEls.length > 1
          ? Array.from(ingEls).map((e) => (e.textContent ?? '').trim()).filter(Boolean)
          : textLines(prop('recipeIngredients') ?? ingEls[0] ?? null)
      const steps = textLines(prop('recipeDirections') ?? prop('recipeInstructions'))
      const category = Array.from(c.querySelectorAll('[itemprop="recipeCategory"], [itemprop="recipeCourse"]'))
        .map((e) => (e.getAttribute('content') ?? e.textContent ?? '').trim())
        .filter(Boolean)
      let imageUrl = ''
      const img = c.querySelector('img')?.getAttribute('src') ?? ''
      const local = img && Object.keys(files).find((k) => k.endsWith(decodeURIComponent(img).replace(/^\.?\//, '')))
      if (local) {
        try {
          imageUrl = await shrinkImage(new Blob([files[local] as BlobPart]))
        } catch {
          imageUrl = ''
        }
      } else if (/^https?:/.test(img)) imageUrl = img
      out.push(
        draft({
          title: val('name'),
          description: val('description'),
          ingredients,
          steps,
          servings: val('recipeYield'),
          totalTime: val('totalTime').replace(/^P.*/, '') || '',
          categories: Array.from(new Set(category)).slice(0, 5),
          sourceUrl: val('recipeSource') || val('url'),
          notes: textLines(prop('recipeNotes')).join('\n'),
          imageUrl,
        }),
      )
    }
    if (out.some((r) => r.title)) return out.filter((r) => r.title)
  }
  // Einzelne gespeicherte Webseite mit JSON-LD
  const r = parseRecipe(html, 'https://import.local/')
  if (r.ingredients.length || r.steps.length) return [draft({ ...r, sourceUrl: '' })]
  return []
}

// ---------- Dateien & Archive ----------

async function fromBytes(name: string, bytes: Uint8Array, files: Files = {}): Promise<RecipeDraft[]> {
  const lower = name.toLowerCase()
  if (isZip(bytes)) {
    const inner = unzipSync(bytes)
    const out: RecipeDraft[] = []
    for (const [n, b] of Object.entries(inner)) {
      if (n.endsWith('/') || n.startsWith('__MACOSX') || /\.(jpe?g|png|gif|webp|heic)$/i.test(n)) continue
      out.push(...(await fromBytes(n, b, inner)))
    }
    return out
  }
  if (isGzip(bytes)) return fromBytes(name.replace(/\.gz$/i, ''), gunzipSync(bytes), files)
  const text = strFromU8(bytes)
  if (/\.html?$/.test(lower) || /^\s*<(!doctype|html)/i.test(text)) return fromHtml(text, files)
  if (/^\s*[[{]/.test(text)) {
    try {
      return await fromJson(JSON.parse(text))
    } catch {
      // kein gültiges JSON: als Text versuchen
    }
  }
  if (/\.(txt|md|text)$/.test(lower) || !/\.\w+$/.test(lower)) {
    const r = parseRecipeText(text)
    return r.title || r.ingredients.length ? [r] : []
  }
  return []
}

export async function importRecipeFile(file: File): Promise<RecipeDraft[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const recipes = await fromBytes(file.name, bytes)
  return recipes
    .filter((r) => r.title || r.ingredients.length || r.steps.length)
    .map((r) => ({ ...r, title: r.title || 'Unbenanntes Rezept' }))
}
