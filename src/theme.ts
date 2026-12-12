// Farbschema und Hell/Dunkel. Gespeichert pro Gerät (localStorage), angewendet über
// CSS-Variablen und das Attribut data-theme am <html>-Element.

export type Mode = 'system' | 'light' | 'dark'

export const ACCENTS = [
  { id: 'gruen', label: 'Grün', color: '#2f7d5b', dark: '#23624a' },
  { id: 'petrol', label: 'Petrol', color: '#1f7a7a', dark: '#175e5e' },
  { id: 'blau', label: 'Blau', color: '#2f6690', dark: '#244f70' },
  { id: 'violett', label: 'Violett', color: '#6a4c93', dark: '#523a72' },
  { id: 'beere', label: 'Beere', color: '#b23a5b', dark: '#8c2d47' },
  { id: 'orange', label: 'Orange', color: '#c8651b', dark: '#9f5015' },
  { id: 'schiefer', label: 'Schiefer', color: '#4a5560', dark: '#38414a' },
] as const

const MODE_KEY = 'mhp-theme-mode'
const ACCENT_KEY = 'mhp-theme-accent'

export const getMode = (): Mode => (localStorage.getItem(MODE_KEY) as Mode) || 'system'
export const getAccent = (): string => localStorage.getItem(ACCENT_KEY) || 'gruen'

const media = window.matchMedia('(prefers-color-scheme: dark)')

export function applyTheme() {
  const mode = getMode()
  const dark = mode === 'dark' || (mode === 'system' && media.matches)
  const accent = ACCENTS.find((a) => a.id === getAccent()) ?? ACCENTS[0]
  const root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  root.style.setProperty('--green', accent.color)
  root.style.setProperty('--green-dark', accent.dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', accent.color)
}

export function setMode(mode: Mode) {
  localStorage.setItem(MODE_KEY, mode)
  applyTheme()
}

export function setAccent(id: string) {
  localStorage.setItem(ACCENT_KEY, id)
  applyTheme()
}

// Bei "wie das System" auf Wechsel der Systemeinstellung reagieren
media.addEventListener('change', () => {
  if (getMode() === 'system') applyTheme()
})

// Symbolstil: bunte Emojis oder reduzierte Linien-Symbole (pro Gerät)
export type IconStyle = 'color' | 'line'
const ICON_KEY = 'mhp-theme-icons'
const iconListeners = new Set<() => void>()

export const getIconStyle = (): IconStyle => (localStorage.getItem(ICON_KEY) === 'line' ? 'line' : 'color')

export function setIconStyle(style: IconStyle) {
  localStorage.setItem(ICON_KEY, style)
  iconListeners.forEach((l) => l())
}

export function subscribeIconStyle(listener: () => void) {
  iconListeners.add(listener)
  return () => {
    iconListeners.delete(listener)
  }
}
