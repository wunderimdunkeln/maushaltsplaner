import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon'
import { createPortal } from 'react-dom'
import { startTimer } from './timers'

type Props = {
  title: string
  steps: string[]
  ingredients: string[]
  onClose: () => void
  onCooked: () => Promise<void> | void
}

/** Zeitangaben in einem Schritt finden: "10 Minuten", "25–30 Min.", "1 Std", "1,5 Stunden" → Sekunden (untere Grenze) */
export function findDurations(text: string): { label: string; seconds: number }[] {
  const re = /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|bis)\s*\d+(?:[.,]\d+)?)?\s*(Stunden|Stunde|Std\.?|Minuten|Minute|Min\.?|Sekunden|Sek\.?)(?![a-zäöü])/gi
  const found: { label: string; seconds: number }[] = []
  for (const m of text.matchAll(re)) {
    const n = Number(m[1].replace(',', '.'))
    const unit = m[2].toLowerCase()
    const factor = unit.startsWith('st') ? 3600 : unit.startsWith('min') ? 60 : 1
    const seconds = Math.round(n * factor)
    if (seconds < 10 || seconds > 24 * 3600 || found.some((f) => f.seconds === seconds)) continue
    const label = factor === 3600 ? `${String(n).replace('.', ',')} Std` : factor === 60 ? `${String(n).replace('.', ',')} Min` : `${n} Sek`
    found.push({ label, seconds })
  }
  return found
}

/** Bildschirm anlassen, solange der Kochmodus offen ist */
function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    let active = true
    const request = async () => {
      try {
        const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
        if (wl && document.visibilityState === 'visible') lock = await wl.request('screen')
        if (!active) void lock?.release()
      } catch {
        // nicht unterstützt oder abgelehnt: dann eben ohne
      }
    }
    void request()
    const onVisible = () => document.visibilityState === 'visible' && void request()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
      void lock?.release().catch(() => {})
    }
  }, [])
}

export default function CookMode({ title, steps, ingredients, onClose, onCooked }: Props) {
  useWakeLock()
  const [i, setI] = useState(0)
  const [showIngredients, setShowIngredients] = useState(false)
  const [started, setStarted] = useState<string>('')
  const [cooked, setCooked] = useState(false)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const last = steps.length // Index des Abschluss-Bildschirms
  const go = (n: number) => {
    setI(Math.max(0, Math.min(last, n)))
    setStarted('')
  }

  // Hintergrund nicht mitscrollen
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const durations = i < last ? findDurations(steps[i]) : []

  return createPortal(
    <div
      className="cook-mode"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const t = touch.current
        touch.current = null
        if (!t || showIngredients) return
        const dx = e.changedTouches[0].clientX - t.x
        const dy = e.changedTouches[0].clientY - t.y
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(i + (dx < 0 ? 1 : -1))
      }}
    >
      <header className="cook-head">
        <button className="link" onClick={onClose}>
          ✕ Schließen
        </button>
        <span className="cook-count">{i < last ? `Schritt ${i + 1} von ${steps.length}` : 'Fertig'}</span>
        {ingredients.length > 0 ? (
          <button className="link" onClick={() => setShowIngredients(!showIngredients)}>
            {showIngredients ? 'Schritte' : 'Zutaten'}
          </button>
        ) : (
          <span />
        )}
      </header>
      <div className="progress">
        <div style={{ width: `${(Math.min(i + 1, steps.length) / steps.length) * 100}%` }} />
      </div>

      {showIngredients ? (
        <ul className="cook-ingredients">
          {ingredients.map((ing, n) => (
            <li key={n}>{ing}</li>
          ))}
        </ul>
      ) : i < last ? (
        <div className="cook-body">
          <p className="cook-title muted">{title}</p>
          <p className="cook-step">{steps[i]}</p>
          {durations.length > 0 && (
            <div className="chips">
              {durations.map((d) => (
                <button
                  key={d.seconds}
                  className="chip"
                  onClick={() => {
                    startTimer(`${title} (Schritt ${i + 1})`, d.seconds)
                    setStarted(d.label)
                  }}
                >
                  <Icon e="⏱️" /> {d.label} starten
                </button>
              ))}
            </div>
          )}
          {started && <p className="small muted">Eieruhr läuft: {started}. Sie klingelt, solange die App offen ist.</p>}
        </div>
      ) : (
        <div className="cook-body center-text">
          <p className="cook-step">Guten Appetit! 🐭</p>
          <button
            className="primary"
            disabled={cooked}
            onClick={async () => {
              await onCooked()
              setCooked(true)
            }}
          >
            {cooked ? 'Als gekocht gemerkt ✓' : '✓ Heute gekocht'}
          </button>
          <button onClick={onClose}>Kochmodus schließen</button>
        </div>
      )}

      {!showIngredients && (
        <footer className="cook-nav">
          <button disabled={i === 0} onClick={() => go(i - 1)}>
            ‹ Zurück
          </button>
          {i < last && (
            <button className="primary" onClick={() => go(i + 1)}>
              {i === last - 1 ? 'Fertig' : 'Weiter ›'}
            </button>
          )}
        </footer>
      )}
    </div>,
    document.body,
  )
}
