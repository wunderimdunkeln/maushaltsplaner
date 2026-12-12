import { useRef, useState, type PointerEvent, type ReactNode } from 'react'

const START = 10 // ab so vielen Pixeln seitwärts gilt es als Wischen
const DONE = 0.35 // Anteil der Breite, ab dem beim Loslassen abgehakt wird
const LEFT = 0.2 // Anteil der Breite nach links, ab dem die Schnellbearbeitung aufgeht

type Props = {
  className: string
  enabled: boolean
  onSwipe: () => void
  onSwipeLeft?: () => void
  children: ReactNode
}

/**
 * Listenzeile, die sich nach rechts wischen lässt. Beim Wischen wird der Name
 * schrittweise durchgestrichen (CSS-Variable --strike von 0 bis 1).
 * Nach links gewischt wird onSwipeLeft aufgerufen (Schnellbearbeitung).
 */
export default function SwipeItem({ className, enabled, onSwipe, onSwipeLeft, children }: Props) {
  const [dx, setDx] = useState(0)
  const [phase, setPhase] = useState<'idle' | 'drag' | 'done'>('idle')
  const [width, setWidth] = useState(300)
  const start = useRef<{ x: number; y: number; width: number; active: boolean } | null>(null)
  const swiped = useRef(false)

  function down(e: PointerEvent<HTMLLIElement>) {
    if (!enabled || phase === 'done' || e.button > 0) return
    // Nicht bei Knöpfen und Eingabefeldern starten
    if ((e.target as HTMLElement).closest('button, input, form')) return
    start.current = { x: e.clientX, y: e.clientY, width: e.currentTarget.offsetWidth, active: false }
  }

  function move(e: PointerEvent<HTMLLIElement>) {
    const s = start.current
    if (!s) return
    const x = e.clientX - s.x
    const y = e.clientY - s.y
    if (!s.active) {
      if (Math.abs(y) > START && Math.abs(y) > Math.abs(x)) {
        start.current = null // Scrollen
        return
      }
      if (x < START && !(onSwipeLeft && x < -START)) return
      s.active = true
      setWidth(s.width)
      setPhase('drag')
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // egal
      }
    }
    // Nach links nur ein Stück mitziehen
    setDx(x > 0 ? x : onSwipeLeft ? Math.max(x, -s.width * 0.3) : 0)
  }

  function up() {
    const s = start.current
    start.current = null
    if (!s?.active) return
    swiped.current = true
    setTimeout(() => (swiped.current = false), 100)
    if (onSwipeLeft && dx <= -s.width * LEFT) {
      setPhase('idle')
      setDx(0)
      onSwipeLeft()
    } else if (dx >= s.width * DONE) {
      // Strich zu Ende ziehen, Zeile zurückgleiten lassen, dann abhaken
      setPhase('done')
      setDx(0)
      setTimeout(() => {
        onSwipe()
        setPhase('idle')
      }, 280)
    } else {
      setPhase('idle')
      setDx(0)
    }
  }

  const strike = phase === 'done' ? 1 : Math.max(0, Math.min(1, dx / (width * DONE)))
  return (
    <li
      className={`${className} swipe ${phase}${dx < 0 ? ' left' : ''}`}
      style={{ transform: dx ? `translateX(${dx}px)` : undefined, ['--strike' as string]: strike }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        start.current = null
        setPhase('idle')
        setDx(0)
      }}
      onClickCapture={(e) => {
        if (swiped.current) {
          e.stopPropagation()
          e.preventDefault()
        }
      }}
    >
      {children}
    </li>
  )
}
