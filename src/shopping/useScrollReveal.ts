import { useEffect, useRef, useState, type RefObject } from 'react'

/**
 * Zeigt etwas nur, wenn nach oben gescrollt wird (wie die Adressleiste im Browser).
 * Beim Runterscrollen verschwindet es wieder. Ganz oben reicht ein kurzes Herunterziehen.
 * `ref`: Element im Tab; ist der Tab ausgeblendet, wird nicht reagiert.
 */
export function useScrollReveal(ref: RefObject<HTMLElement | null>) {
  const [shown, setShown] = useState(false)
  const lastY = useRef(0)
  const touchY = useRef<number | null>(null)
  useEffect(() => {
    const visible = () => !!ref.current && ref.current.offsetParent !== null
    lastY.current = window.scrollY
    const onScroll = () => {
      if (!visible()) return
      const y = window.scrollY
      const dy = y - lastY.current
      if (Math.abs(dy) < 6) return
      lastY.current = y
      if (dy < 0) setShown(true)
      else if (y > 24) setShown(false)
    }
    // Ganz oben gibt es nichts mehr zu scrollen: Herunterziehen zeigt die Leiste trotzdem
    const onStart = (e: TouchEvent) => (touchY.current = visible() && window.scrollY <= 0 ? e.touches[0].clientY : null)
    const onMove = (e: TouchEvent) => {
      if (touchY.current !== null && e.touches[0].clientY - touchY.current > 30) {
        setShown(true)
        touchY.current = null
      }
    }
    const onWheel = (e: WheelEvent) => visible() && e.deltaY < 0 && window.scrollY <= 0 && setShown(true)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('wheel', onWheel)
    }
  }, [ref])
  return shown
}
