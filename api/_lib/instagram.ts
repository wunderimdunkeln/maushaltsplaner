// Instagram: Bildunterschrift eines öffentlichen Posts über die Einbettungsseite lesen (ohne Login).
// Die Einbettungsseite ist dieselbe, die Webseiten für eingebettete Posts nutzen.

import { decode } from './recipe-parser.js'

const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

export function instagramCode(url: URL): string | null {
  if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return null
  return url.pathname.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/)?.[1] ?? null
}

export type InstagramPost = { caption: string; imageBase64: string; author: string }

export async function fetchInstagram(code: string): Promise<InstagramPost> {
  const res = await fetch(`https://www.instagram.com/p/${code}/embed/captioned/`, {
    signal: AbortSignal.timeout(12_000),
    headers: { 'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9', Accept: 'text/html' },
  })
  if (!res.ok) throw new Error(`Instagram antwortet mit Fehler ${res.status}.`)
  const html = await res.text()

  let caption = ''
  let author = ''
  const start = html.indexOf('class="Caption"')
  if (start >= 0) {
    // Die Bildunterschrift endet beim nächsten <div> (Kommentare) bzw. </div>
    const from = html.indexOf('>', start) + 1
    const ends = [html.indexOf('<div', from), html.indexOf('</div>', from)].filter((i) => i >= 0)
    let block = html.slice(from, ends.length ? Math.min(...ends) : from + 50_000)
    author = decode(block.match(/class="CaptionUsername"[^>]*>([^<]*)</)?.[1] ?? '')
    block = block.replace(/<a[^>]*class="CaptionUsername"[^>]*>[\s\S]*?<\/a>/, '')
    caption = decode(
      block
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ''),
    )
      .split('\n')
      .map((l) => l.trim())
      .join('\n')
      .trim()
  }
  if (!caption) {
    // Ersatz: Beschreibung aus den Meta-Daten
    const og = html.match(/<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']*)["']/i)?.[1]
    caption = og ? decode(og) : ''
  }
  if (!caption) throw new Error('Instagram hat die Bildunterschrift nicht herausgegeben.')

  let imageBase64 = ''
  const imgTag = html.match(/<img[^>]*class="EmbeddedMediaImage"[^>]*>/)?.[0] ?? ''
  const img = imgTag.match(/\ssrc="([^"]+)"/)?.[1]
  if (img) {
    try {
      const r = await fetch(decode(img), { signal: AbortSignal.timeout(8_000), headers: { 'User-Agent': UA } })
      const buf = Buffer.from(await r.arrayBuffer())
      if (r.ok && buf.length < 2_000_000) imageBase64 = buf.toString('base64')
    } catch {
      // ohne Bild weitermachen
    }
  }
  return { caption, imageBase64, author }
}
