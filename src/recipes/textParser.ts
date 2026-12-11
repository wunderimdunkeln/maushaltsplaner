// Macht aus losem Text (Texterkennung eines Screenshots, kopierter Text, geteilter Text aus einer
// anderen App) einen Rezept-Entwurf. Arbeitet mit einfachen Regeln: Überschriften wie "Zutaten" und
// "Zubereitung" erkennen, sonst Mengenangaben am Zeilenanfang als Zutat werten.

import { emptyDraft, type RecipeDraft } from './types'

const ING_HEAD = /^(zutaten|zutatenliste|ingredients|einkaufsliste|du brauchst|ihr braucht|das brauchst du|für den teig|für die soße|für die sauce|für das dressing|für die füllung|für den belag)\b/i
const STEP_HEAD = /^(zubereitung|zubereitungsschritte|anleitung|so geht'?s|so wird'?s gemacht|schritte|arbeitsschritte|instructions|directions|method|preparation|steps)\b/i
const NOTE_HEAD = /^(notizen?|tipps?|hinweise?|notes?|tips?)\b/i
const QTY_START = /^(\d+([.,/]\d+)?|[½¼¾⅓⅔⅛]|\d+\s*[½¼¾⅓⅔]|ca\.?\s*\d|etwa\s*\d|eine?n?\b|zwei\b|drei\b|vier\b|etwas\b|einige\b|ein paar\b|eine prise\b|prise\b|msp\.?\b|nach (belieben|geschmack)\b|salz\b|pfeffer\b)/i
const UNITS = 'g|gr|kg|ml|l|cl|dl|el|tl|essl\\.?|teel\\.?|esslöffel|teelöffel|prise|prisen|stk\\.?|stück|bund|dose|dosen|pck\\.?|päckchen|packung|becher|tasse|tassen|zehe|zehen|scheibe|scheiben|zweig|zweige|handvoll|cup|cups|tbsp|tsp|oz|lb'
const UNIT = new RegExp(`\\b(${UNITS})\\b`, 'i')
const QTY_ONLY = new RegExp(`^(\\d+([.,/]\\d+)?|[½¼¾⅓⅔⅛]|\\d+\\s*[½¼¾⅓⅔])\\s*(${UNITS})?$`, 'i')
const STEP_NUM = /^(schritt\s*)?(\d{1,2})\s*[.):]\s*|^schritt\s*\d{1,2}\s*/i
const BULLET = /^[•·●○◦▪▫■□☐☑✓✔▢\-–—*>»o]\s+/
const NOISE = [
  /^\d{1,2}[:.]\d{2}(\s*(uhr|am|pm))?$/i, // Uhrzeit in der Statusleiste
  /^((lte|5g|4g|3g|wlan|wifi|e)\s*)?\d{1,3}\s*%$/i, // Akkustand
  /^\d{1,2}:\d{2}\b.{0,20}$/, // Statusleiste mit Uhrzeit
  /^(lte|5g|4g|wlan|wifi)$/i,
  /^(teilen|speichern|drucken|merken|share|save|print|kommentare?|bewertungen?|zurück|back|mehr|weiterlesen|werbung|anzeige)$/i,
  /^[^a-zäöüß0-9½¼¾]+$/i, // nur Sonderzeichen
]

const SERVINGS = /(\d+)\s*(portionen|portion|personen|person|stück|servings|serves|pers\.)/i
const SERVINGS_ALT = /(portionen|personen|für)\s*:?\s*(\d+)/i
const TIME = /(\d+)\s*(std\.?|stunden?|h)\b(\s*(\d+)\s*(min\.?|minuten))?|(\d+)\s*(min\.?|minuten)\b/i

function cleanLine(l: string) {
  return l
    .replace(/(^|\s)#[\p{L}\p{N}_]+/gu, ' ') // Hashtags (Instagram)
    .replace(/^(?:[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\s]|\uFE0F|\u200D)+/u, '') // Emojis am Zeilenanfang
    .replace(/[|]/g, ' ')
    .replace(BULLET, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const isNoise = (l: string) => l.length < 2 || NOISE.some((re) => re.test(l))

function looksLikeIngredient(l: string) {
  if (l.length > 70) return false
  if (QTY_START.test(l)) return true
  // "Mehl 200 g" (Menge hinten, wie in manchen Apps)
  return /\d+([.,]\d+)?\s*[a-zäöü.]{0,6}$/i.test(l) && UNIT.test(l) && l.split(' ').length <= 6
}

/** Verbindet Zeilen, die nur eine Menge enthalten, mit der folgenden Zutat ("200 g" + "Mehl"). */
function mergeIngredients(lines: string[]) {
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (QTY_ONLY.test(l) && i + 1 < lines.length && !QTY_ONLY.test(lines[i + 1])) {
      out.push(`${l} ${lines[++i]}`)
    } else if (out.length && /^[a-zäöü(]/.test(l) && !QTY_START.test(l) && /[,(-]$/.test(out[out.length - 1])) {
      out[out.length - 1] += ` ${l}`
    } else {
      out.push(l)
    }
  }
  return out
}

/** Fügt umbrochene Zeilen wieder zu Schritten zusammen. */
function mergeSteps(lines: string[], paragraphBreaks: Set<number>) {
  // Nummern ohne Punkt ("1 Zwiebel würfeln …") nur zählen, wenn sie fortlaufend 1, 2, 3 … sind
  const bareNum = new Set<number>()
  let expect = 1
  lines.forEach((l, i) => {
    const m = l.match(/^(\d{1,2})\s+\S/)
    if (m && +m[1] === expect) {
      bareNum.add(i)
      expect++
    }
  })
  const useBare = bareNum.size >= 2
  const marker = (l: string, i: number) => STEP_NUM.test(l) || (useBare && bareNum.has(i))
  const numbered = lines.filter((l, i) => marker(l, i)).length >= 2
  const out: string[] = []
  lines.forEach((raw, i) => {
    const isNum = marker(raw, i)
    const l = (STEP_NUM.test(raw) ? raw.replace(STEP_NUM, '') : isNum ? raw.replace(/^\d{1,2}\s+/, '') : raw).trim()
    if (!l) {
      if (isNum) out.push('')
      return
    }
    const prev = out[out.length - 1]
    const startNew =
      prev === undefined ||
      (numbered ? isNum : paragraphBreaks.has(i) || /[.!?:)]$/.test(prev))
    if (startNew && prev !== '') out.push(l)
    else out[out.length - 1] = prev ? `${prev} ${l}`.replace(/(\w)- (\w)/g, '$1$2') : l
  })
  return out.map((s) => s.trim()).filter(Boolean)
}

function findMeta(text: string) {
  const s = text.match(SERVINGS) ?? null
  const s2 = s ? null : text.match(SERVINGS_ALT)
  const servings = s ? s[1] : s2 ? s2[2] : ''
  const t = text.match(TIME)
  let totalTime = ''
  if (t) {
    if (t[1]) totalTime = `${t[1]} Std.${t[4] ? ` ${t[4]} Min.` : ''}`
    else if (t[6]) totalTime = `${t[6]} Min.`
  }
  return { servings, totalTime }
}

export function parseRecipeText(text: string): RecipeDraft {
  const draft = emptyDraft()
  const rawLines = text.replace(/\r/g, '').split('\n')
  // Leerzeilen merken: sie trennen oft Absätze bzw. Schritte
  const lines: string[] = []
  const breaks = new Set<number>()
  for (const r of rawLines) {
    const l = cleanLine(r)
    if (!l) {
      breaks.add(lines.length)
      continue
    }
    if (!isNoise(l)) lines.push(l)
  }
  if (!lines.length) return draft

  type Section = 'head' | 'ing' | 'steps' | 'notes'
  let section: Section = 'head'
  const head: string[] = []
  const ing: string[] = []
  const steps: { line: string; idx: number }[] = []
  const notes: string[] = []
  let sawHeadings = false

  lines.forEach((l, i) => {
    const bare = l.replace(/[:\s]+$/, '')
    if (ING_HEAD.test(bare) && bare.length < 40) {
      section = 'ing'
      sawHeadings = true
      // "Zutaten für 4 Portionen"
      const m = findMeta(bare)
      if (m.servings && !draft.servings) draft.servings = m.servings
      // Unter-Überschriften wie "Für den Teig:" als eigene Zeile behalten
      if (/^für /i.test(bare)) ing.push(`${bare}:`)
      return
    }
    if (STEP_HEAD.test(bare) && bare.length < 40) {
      section = 'steps'
      sawHeadings = true
      return
    }
    if (NOTE_HEAD.test(bare) && bare.length < 30) {
      section = 'notes'
      return
    }
    if (section === 'head') head.push(l)
    else if (section === 'ing') {
      // Ein langer Satz nach den Zutaten ohne "Zubereitung"-Überschrift: das sind schon Schritte
      if (!steps.length && l.length > 70 && !looksLikeIngredient(l) && ing.length > 0) {
        section = 'steps'
        steps.push({ line: l, idx: i })
      } else ing.push(l)
    } else if (section === 'steps') steps.push({ line: l, idx: i })
    else notes.push(l)
  })

  // Keine Überschriften gefunden: Zeilen nach Form aufteilen
  if (!sawHeadings) {
    const rest = head.splice(0)
    let titleTaken = false
    rest.forEach((l, i) => {
      if (!titleTaken && !looksLikeIngredient(l) && l.length <= 80) {
        head.push(l)
        titleTaken = true
      } else if (looksLikeIngredient(l) || (QTY_ONLY.test(l) && i + 1 < rest.length)) ing.push(l)
      else if (l.length < 40 && !steps.length && !ing.length) head.push(l)
      else steps.push({ line: l, idx: lines.indexOf(l) })
    })
  }

  // Titel: erste sinnvolle Zeile im Kopf, die keine Zeit-/Portionsangabe ist
  const titleLine = head.find(
    (l) =>
      l.length >= 3 &&
      !SERVINGS.test(l) &&
      !TIME.test(l) &&
      !/^(rezept|recipe)$/i.test(l) &&
      !/^(hallo|hey|hi|huhu|moin|servus|guten (morgen|abend|tag)|ihr lieben)\b/i.test(l),
  )
  let title = titleLine ?? ''
  const headRest = head.filter((l) => l !== titleLine)
  // Umbrochener Titel ("Linsen-Curry mit" / "Kokosmilch")
  const next = headRest[0]
  const ti = titleLine ? lines.indexOf(titleLine) : -1
  if (
    next &&
    /(\s(mit|und|an|auf|in|im|vom|von|aus|nach|à|al|alla|&)|[-,])$/i.test(title) &&
    lines[ti + 1] === next &&
    !breaks.has(ti + 1) &&
    next.length < 40
  ) {
    title = `${title}${title.endsWith('-') ? '' : ' '}${next}`
    headRest.shift()
  }
  draft.title = title
  const meta = findMeta([...head, ...ing.slice(0, 2)].join('\n'))
  draft.servings ||= meta.servings
  draft.totalTime = meta.totalTime
  // Längere Kopfzeilen sind meist eine Beschreibung
  draft.description = headRest.filter((l) => l.length > 40 && !TIME.test(l)).join(' ')

  draft.ingredients = mergeIngredients(ing)
  const stepBreaks = new Set<number>()
  steps.forEach((s, j) => {
    if (breaks.has(s.idx)) stepBreaks.add(j)
  })
  draft.steps = mergeSteps(steps.map((s) => s.line), stepBreaks)
  draft.notes = notes.join('\n')
  return draft
}
