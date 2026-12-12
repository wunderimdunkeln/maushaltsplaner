import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react'

/**
 * Zurück-Taste (Android) innerhalb der App behandeln, statt die App zu beenden.
 *
 * Trick: Über dem eigentlichen Verlaufseintrag liegt immer ein zweiter ("Falle").
 * Die Zurück-Taste entfernt nur diesen; wir merken das am popstate-Ereignis,
 * schließen das zuletzt geöffnete Fenster bzw. die Unteransicht und legen die Falle neu an.
 * So verlässt nur die Home-Taste die App.
 */

type Entry = { id: number; scope: string; onBack: () => void }
const stack: Entry[] = []
let seq = 0
let lastUrl = typeof window === 'undefined' ? '' : window.location.href

/** Tab, in dem eine Ansicht liegt ("global" = Kopfzeile/Fenster über allem) */
export const BackScope = createContext('global')

/**
 * Solange `active` wahr ist, ruft die Zurück-Taste `onBack` auf.
 * Was zuletzt geöffnet wurde, wird zuerst geschlossen.
 */
export function useBack(active: boolean, onBack: () => void) {
  const scope = useContext(BackScope)
  const ref = useRef(onBack)
  useLayoutEffect(() => {
    ref.current = onBack
  })
  useEffect(() => {
    if (!active) return
    const entry: Entry = { id: ++seq, scope, onBack: () => ref.current() }
    stack.push(entry)
    return () => {
      const i = stack.indexOf(entry)
      if (i >= 0) stack.splice(i, 1)
    }
  }, [active, scope])
}

/** Adresse ändern, ohne einen Verlaufseintrag anzulegen (Falle bleibt erhalten) */
export function replaceUrl(url: string) {
  window.history.replaceState(window.history.state, '', url)
  lastUrl = window.location.href
}

function arm() {
  window.history.pushState({ mhpTrap: true }, '', lastUrl)
}

/**
 * Einmal in der Startseite aufrufen. `currentTab` liefert den sichtbaren Tab,
 * `fallback` wird aufgerufen, wenn nichts mehr zu schließen ist (z. B. zurück zum ersten Tab).
 */
export function installBackButton(currentTab: () => string, fallback: () => void) {
  lastUrl = window.location.href
  // Falle nur einmal pro Dokument anlegen (z. B. nicht doppelt nach Hot-Reload)
  if (!window.history.state?.mhpTrap) arm()
  // Chrome überspringt Einträge, die ohne Tippen angelegt wurden. Darum nach jedem
  // Zurück beim nächsten Tippen sicherheitshalber neu anlegen, falls die Falle fehlt.
  const onPointer = () => {
    if (!window.history.state?.mhpTrap) arm()
  }
  const onPop = () => {
    // Der darunterliegende Eintrag hat evtl. eine alte Adresse (#tab): auf die aktuelle zurücksetzen,
    // damit kein falscher Tab aufgeht.
    window.history.replaceState(null, '', lastUrl)
    const tab = currentTab()
    let top: Entry | undefined
    for (let i = stack.length - 1; i >= 0; i--) {
      const e = stack[i]
      if (e.scope === 'global' || e.scope === tab) {
        top = e
        break
      }
    }
    if (top) top.onBack()
    else fallback()
    arm()
  }
  // Adresse kann sich auch von außen ändern (Tippen auf eine Benachrichtigung)
  const onHash = () => {
    lastUrl = window.location.href
  }
  window.addEventListener('popstate', onPop)
  window.addEventListener('hashchange', onHash)
  window.addEventListener('pointerdown', onPointer, true)
  return () => {
    window.removeEventListener('popstate', onPop)
    window.removeEventListener('hashchange', onHash)
    window.removeEventListener('pointerdown', onPointer, true)
  }
}
