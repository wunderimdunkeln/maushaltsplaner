// Texterkennung auf dem Handy selbst (Tesseract), kostenlos und ohne Server.
// Beim ersten Mal werden die deutschen Sprachdaten (einige MB) aus dem Netz geladen und danach zwischengespeichert.

export async function recognizeImages(files: File[], onProgress: (percent: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js')
  let current = 0
  const worker = await createWorker(['deu', 'eng'], 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress(Math.round(((current + m.progress) / files.length) * 100))
    },
  })
  try {
    const texts: string[] = []
    for (; current < files.length; current++) {
      const { data } = await worker.recognize(files[current])
      texts.push(data.text)
    }
    onProgress(100)
    return dedupe(texts)
  } finally {
    await worker.terminate()
  }
}

// Mehrere Screenshots überlappen beim Scrollen oft: doppelte Zeilen nur einmal übernehmen
function dedupe(texts: string[]) {
  const seen = new Set<string>()
  return texts
    .map((t, i) =>
      t
        .split('\n')
        .filter((line) => {
          const key = line.trim().toLowerCase()
          if (key.length < 6) return true
          if (i > 0 && seen.has(key)) return false
          seen.add(key)
          return true
        })
        .join('\n'),
    )
    .join('\n\n')
}
