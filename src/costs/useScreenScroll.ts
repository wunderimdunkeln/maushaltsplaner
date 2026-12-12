import { useEffect, useLayoutEffect, useRef } from 'react'

/**
 * Jeder Bildschirm im Kosten-Tab (Übersicht, Gruppe, Formular …) startet oben,
 * statt die Scrollposition des vorherigen zu übernehmen – sonst steckt sein Anfang hinter der Kopfzeile.
 * Bildschirme mit rememberKey (z. B. die Ausgabenliste einer Gruppe) bekommen beim Zurückkehren
 * ihre letzte Position wieder.
 */
export function useScreenScroll(screen: string, rememberKey?: string) {
  const saved = useRef(new Map<string, number>())
  const current = useRef<{ screen: string; remember?: string } | null>(null)

  // Position laufend merken, solange ein zu merkender Bildschirm sichtbar ist
  // (beim Wechsel ist die Seite schon kürzer und die Position abgeschnitten)
  useEffect(() => {
    const onScroll = () => {
      const c = current.current
      // Nur zählen, solange der Kosten-Tab offen ist (andere Tabs scrollen dasselbe Fenster)
      if (c?.remember && window.location.hash.startsWith('#kosten')) saved.current.set(c.remember, window.scrollY)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useLayoutEffect(() => {
    const prev = current.current
    current.current = { screen, remember: rememberKey }
    if (!prev || prev.screen === screen) return
    window.scrollTo(0, rememberKey ? (saved.current.get(rememberKey) ?? 0) : 0)
  }, [screen, rememberKey])
}
