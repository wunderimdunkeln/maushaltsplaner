import { useEffect, useLayoutEffect, useRef } from 'react'

/**
 * Sprung zu einem bestimmten Eintrag über die Adresse, z. B. #rezepte/abc123 (aus der Suche).
 * Ruft `open("abc123")` auf, sobald der Tab geladen ist oder sich die Adresse ändert,
 * und setzt die Adresse danach wieder auf #rezepte zurück.
 */
export function useDeepLink(tab: string, open: (rest: string) => void) {
  const openRef = useRef(open)
  useLayoutEffect(() => {
    openRef.current = open
  })
  useEffect(() => {
    const check = () => {
      const h = decodeURIComponent(window.location.hash.slice(1))
      if (!h.startsWith(`${tab}/`)) return
      const rest = h.slice(tab.length + 1)
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${tab}`)
      if (rest) openRef.current(rest)
    }
    check()
    window.addEventListener('hashchange', check)
    return () => window.removeEventListener('hashchange', check)
  }, [tab])
}

/** Zu einem Tab (und optional einem Eintrag darin) springen */
export function navigateTo(tab: string, rest?: string) {
  window.location.hash = rest ? `${tab}/${encodeURIComponent(rest)}` : tab
}
