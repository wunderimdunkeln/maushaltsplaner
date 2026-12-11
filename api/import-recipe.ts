import type { VercelRequest, VercelResponse } from '@vercel/node'
import { verifyUser } from './_lib/auth.js'
import { parseRecipe } from './_lib/recipe-parser.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  try {
    await verifyUser(req.headers.authorization)
    const url = String((req.body as { url?: string })?.url ?? '').trim()
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return res.status(400).json({ error: 'Das ist kein gültiger Link.' })
    }
    if (!/^https?:$/.test(parsed.protocol)) return res.status(400).json({ error: 'Nur http/https-Links.' })

    const page = await fetch(parsed, {
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
        Accept: 'text/html,application/xhtml+xml',
      },
    })
    if (!page.ok) return res.status(502).json({ error: `Die Seite antwortet mit Fehler ${page.status}.` })
    const html = (await page.text()).slice(0, 3_000_000)
    const recipe = parseRecipe(html, page.url || url)
    return res.status(200).json(recipe)
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: e instanceof Error ? e.message : 'Import fehlgeschlagen' })
  }
}
