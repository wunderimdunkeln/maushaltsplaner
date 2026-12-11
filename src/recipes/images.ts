// Verkleinert Fotos, damit sie direkt im Rezept gespeichert werden können (ohne Bild-Speicher).
// Ein Firestore-Dokument darf höchstens 1 MB groß sein; ein Bild hier hat meist 50–120 KB.

export async function shrinkImage(source: Blob, maxSize = 900, quality = 0.72): Promise<string> {
  const bitmap = await createImageBitmap(source)
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  let q = quality
  let url = canvas.toDataURL('image/jpeg', q)
  while (url.length > 300_000 && q > 0.4) {
    q -= 0.1
    url = canvas.toDataURL('image/jpeg', q)
  }
  return url
}

export function base64ToBlob(b64: string, type = 'image/jpeg'): Blob {
  const clean = b64.replace(/^data:[^,]*,/, '').replace(/\s/g, '')
  const bin = atob(clean)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

/** Bild aus Base64-Text verkleinern; bei Fehlern einfach ohne Bild weitermachen. */
export async function shrinkBase64(b64: unknown): Promise<string> {
  if (typeof b64 !== 'string' || b64.length < 100) return ''
  try {
    return await shrinkImage(base64ToBlob(b64))
  } catch {
    return ''
  }
}
