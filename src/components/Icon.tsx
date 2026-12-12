import { useSyncExternalStore } from 'react'
import { getIconStyle, subscribeIconStyle, type IconStyle } from '../theme'

// Symbole der App. Gespeichert und im Code stehen weiterhin Emojis (z. B. 🥦),
// im reduzierten Stil wird stattdessen ein einfarbiges Linien-Symbol gezeichnet
// (24er-Raster, abgerundet, wie die Tab-Leiste und das App-Symbol).
const LINE: Record<string, React.ReactNode> = {
  // Einkauf
  '🛒': (
    <>
      <path d="M3 4h2.2l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.5-1.2L20 8H6.2" />
      <circle cx="9.5" cy="19.5" r="1.3" />
      <circle cx="16.5" cy="19.5" r="1.3" />
    </>
  ),
  '🛍': (
    <>
      <path d="M5 8h14l-1 12H6z" />
      <path d="M9 10V7a3 3 0 0 1 6 0v3" />
    </>
  ),
  '🥦': (
    <>
      <path d="M7.5 13a3.5 3.5 0 0 1-.5-6.9A4 4 0 0 1 14.5 5a3.5 3.5 0 0 1 2.5 8z" />
      <path d="M10 13v7h4v-7M12 13v-2.5" />
    </>
  ),
  '🥖': (
    <>
      <path d="M5.5 18.5a3 3 0 0 1 0-4.2l8.8-8.8a3 3 0 0 1 4.2 4.2l-8.8 8.8a3 3 0 0 1-4.2 0z" />
      <path d="m9 12 2 2M12 9l2 2M15 6.5l1.5 1.5" />
    </>
  ),
  '🧀': (
    <>
      <path d="M3.5 17V11L17 5.5 20.5 11v6a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z" />
      <path d="M3.5 11h17" />
      <circle cx="9" cy="14.5" r="1.2" />
      <circle cx="15" cy="15" r="0.9" />
    </>
  ),
  '🥩': (
    <>
      <path d="M4.5 13.5C3.5 8.5 7.5 4 12.5 4.5c4.5.4 7.5 3.8 7 7.5-.4 3.2-3 4.8-5.5 5-1.8.1-2.6 1.4-4.5 2.3-2.3 1-4.3-.6-5-5.8z" />
      <path d="M7.5 12.5c0-3 2.3-5 5-5" />
      <circle cx="14.5" cy="11.5" r="1.6" />
    </>
  ),
  '🧊': (
    <>
      <path d="M12 3.5 19.5 8v8L12 20.5 4.5 16V8z" />
      <path d="M4.5 8 12 12.5 19.5 8M12 12.5v8" />
    </>
  ),
  '🥫': (
    <>
      <ellipse cx="12" cy="5.5" rx="6" ry="2" />
      <path d="M6 5.5v13c0 1.1 2.7 2 6 2s6-.9 6-2v-13" />
      <path d="M6 9.5c0 1.1 2.7 2 6 2s6-.9 6-2M6 15c0 1.1 2.7 2 6 2s6-.9 6-2" />
    </>
  ),
  '🥤': (
    <>
      <path d="M6 8h12l-1.3 12H7.3z" />
      <path d="M5 8h14M12 8l1-5h3" />
    </>
  ),
  '🍫': (
    <>
      <rect x="6" y="3" width="12" height="18" rx="2" />
      <path d="M6 9h12M6 15h12M12 3v18" />
    </>
  ),
  '🧻': (
    <>
      <ellipse cx="8" cy="9" rx="4" ry="5.5" />
      <circle cx="8" cy="9" r="1.2" />
      <path d="M8 3.5h8c2.2 0 4 2.5 4 5.5v11.5H8" />
      <path d="M12 20.5v-6" />
    </>
  ),
  // Rezepte und Planung
  '🍲': (
    <>
      <path d="M4 11h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z" />
      <path d="M2.5 11h19" />
      <path d="M9 7.5c0-1.2 1-1.5 1-2.7M14 7.5c0-1.2 1-1.5 1-2.7" />
    </>
  ),
  '🍽': (
    <>
      <circle cx="12" cy="12" r="5" />
      <path d="M3 3.5v4a1.5 1.5 0 0 0 3 0v-4M4.5 3.5v17" />
      <path d="M21 20.5V3.5c-1.7 1-2.5 3-2.5 6v3.5H21" />
    </>
  ),
  '📅': (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <path d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" strokeWidth="2.4" />
    </>
  ),
  '✅': (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <path d="m8 12.3 2.7 2.7L16 9.5" />
    </>
  ),
  '🔁': (
    <>
      <path d="M17 3.5 20 6.5l-3 3" />
      <path d="M4 11.5v-1a4 4 0 0 1 4-4h12" />
      <path d="M7 20.5 4 17.5l3-3" />
      <path d="M20 12.5v1a4 4 0 0 1-4 4H4" />
    </>
  ),
  '🔄': (
    <>
      <path d="M19.5 12a7.5 7.5 0 0 1-13.4 4.6M4.5 12a7.5 7.5 0 0 1 13.4-4.6" />
      <path d="M18.5 3.5v4h-4M5.5 20.5v-4h4" />
    </>
  ),
  '💡': (
    <>
      <path d="M9 17.5h6M10 20.5h4" />
      <path d="M9 14.5a6 6 0 1 1 6 0c-.6.4-1 1-1 1.7v1.3h-4v-1.3c0-.7-.4-1.3-1-1.7z" />
    </>
  ),
  '🎉': (
    <>
      <path d="M4 20 8.5 8l7.5 7.5z" />
      <path d="M13 4c.5 1.5 0 3-1 4M16 11c1-1 2.5-1.5 4-1M15.5 4.5v.01M19.5 6v.01M20 14v.01" />
    </>
  ),
  '⭐': <path d="m12 3.5 2.6 5.3 5.9.8-4.3 4.2 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.2 5.9-.8z" />,
  // Werkzeuge
  '✏': (
    <>
      <path d="M15.5 4.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" />
      <path d="m13.5 6.5 3 3" />
    </>
  ),
  '🗑': (
    <>
      <path d="M4 6.5h16M9.5 6.5V4.5h5v2" />
      <path d="M6 6.5 7 20h10l1-13.5" />
      <path d="M10 10.5v6M14 10.5v6" />
    </>
  ),
  '📷': (
    <>
      <path d="M3.5 9a2 2 0 0 1 2-2h2l1.5-2.5h6L16.5 7h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  '📁': <path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  '🗂': (
    <>
      <path d="M3.5 9a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      <path d="M6.5 7V5.5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.5H17a1.5 1.5 0 0 1 1.5 1.5v2" />
    </>
  ),
  '📥': (
    <>
      <path d="M4 13.5h4.5l1 2.5h5l1-2.5H20V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z" />
      <path d="M12 3.5v9M8.5 9l3.5 3.5L15.5 9" />
    </>
  ),
  '📦': (
    <>
      <path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9z" />
      <path d="M4 7.5 12 11.5 20 7.5M12 11.5v9M8 5.5l8 4" />
    </>
  ),
  '📱': (
    <>
      <rect x="6.5" y="3" width="11" height="18" rx="2.5" />
      <path d="M11 18h2" />
    </>
  ),
  '☀': (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  '🌙': <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" />,
  // Kosten
  '💶': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15 8.6a4 4 0 1 0 0 6.8M7.5 11h5.5M7.5 13.2h5" />
    </>
  ),
  '🤝': (
    <>
      <path d="m2.5 11 3-5 4 1.5 2.5-1 2.5 1 4-1.5 3 5-3 2" />
      <path d="M9.5 7.5 7 10.5a1.4 1.4 0 0 0 2 2l2.5-2 5.5 4.5a1.3 1.3 0 0 1-1.8 1.9l-2-1.6M14.5 16.8l-1.5-1.2M12.5 18.4 11 17.2M5.5 13l5.5 5" />
    </>
  ),
  '🏠': (
    <>
      <path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z" />
      <path d="M9.8 20.5v-4.2a2.2 2.2 0 0 1 4.4 0v4.2" />
    </>
  ),
  '✈': <path d="M10.5 13.5 4 11l1.5-1.5 6.5.8 4.5-4.5a2 2 0 0 1 3 3L15 13.5l.8 6.5-1.5 1.5-2.5-6.5-3 3v2.5L7.3 22l-1.3-3-3-1.3 1.5-1.5H7z" />,
  '🚗': (
    <>
      <path d="M4 16.5v-4l2-5a2 2 0 0 1 1.9-1.3h8.2A2 2 0 0 1 18 7.5l2 5v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" />
      <path d="M4 12.5h16M6.5 17.5v2M17.5 17.5v2" />
      <path d="M7.5 15h.01M16.5 15h.01" strokeWidth="2.6" />
    </>
  ),
  '🎁': (
    <>
      <rect x="4" y="8.5" width="16" height="4" rx="1" />
      <path d="M5.5 12.5v7a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-7M12 8.5v12" />
      <path d="M12 8.5c-1-3-5-4.5-5.5-2S10 8.5 12 8.5zM12 8.5c1-3 5-4.5 5.5-2S14 8.5 12 8.5z" />
    </>
  ),
  '🐾': (
    <>
      <path d="M8 17.5c0-2.5 2-5 4-5s4 2.5 4 5c0 1.5-1.3 2.5-2.5 2.2-1-.3-2-.3-3 0C9.3 20 8 19 8 17.5z" />
      <ellipse cx="6" cy="11" rx="1.6" ry="2" />
      <ellipse cx="9.5" cy="6.5" rx="1.6" ry="2.2" />
      <ellipse cx="14.5" cy="6.5" rx="1.6" ry="2.2" />
      <ellipse cx="18" cy="11" rx="1.6" ry="2" />
    </>
  ),
  '👶': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5c-1.5 1.5-1 3 .5 3" />
      <path d="M9 11h.01M15 11h.01" strokeWidth="2.6" />
      <path d="M9.5 15a3.5 3.5 0 0 0 5 0" />
    </>
  ),
  '🏋': (
    <>
      <path d="M8 12h8" />
      <rect x="4.5" y="7" width="3.5" height="10" rx="1.2" />
      <rect x="16" y="7" width="3.5" height="10" rx="1.2" />
      <path d="M2.5 10v4M21.5 10v4" />
    </>
  ),
  '🎄': (
    <>
      <path d="M12 3 7 9.5h2.5L6 14.5h3L5 20h14l-4-5.5h3l-3.5-5H17z" />
      <path d="M12 20v1.5" />
    </>
  ),
  '💼': (
    <>
      <rect x="3.5" y="7" width="17" height="13" rx="2" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17" />
    </>
  ),
  // Neue Bereiche: Rezepte-Extras, Listen, Haushalt-Tab, Suche
  '❤': <path d="M12 19.5s-7.5-4.6-7.5-9.7A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6c0 5.1-7.5 9.7-7.5 9.7z" />,
  '🤍': <path d="M12 19.5s-7.5-4.6-7.5-9.7A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6c0 5.1-7.5 9.7-7.5 9.7z" />,
  '👨‍🍳': (
    <>
      <path d="M7 13.5a3.5 3.5 0 0 1-.6-6.9 5 5 0 0 1 11.2 0 3.5 3.5 0 0 1-.6 6.9z" />
      <path d="M7.5 13.5V19h9v-5.5M7.5 16.5h9" />
    </>
  ),
  '⏱': (
    <>
      <circle cx="12" cy="13.5" r="7" />
      <path d="M12 13.5V10M10 3.5h4M12 3.5v3" />
    </>
  ),
  '⏰': (
    <>
      <circle cx="12" cy="13" r="7" />
      <path d="M12 9.5V13l2.5 1.5M4.5 5.5l2.5-2M19.5 5.5l-2.5-2" />
    </>
  ),
  '⏳': (
    <>
      <path d="M6.5 3.5h11M6.5 20.5h11" />
      <path d="M8 3.5c0 4.5 8 4.5 8 8.5s-8 4-8 8.5M16 3.5c0 4.5-8 4.5-8 8.5s8 4 8 8.5" />
    </>
  ),
  '🥕': (
    <>
      <path d="M14.5 9.5 4 20l2.5-9.5a4 4 0 0 1 8-1z" />
      <path d="M14.5 9.5c1-2 2.5-3 4.5-3M14 8c0-2 .5-3.5 2-4.5M15.5 10.5c2 0 3.5.5 4.5 2" />
    </>
  ),
  '🧴': (
    <>
      <rect x="7" y="9" width="10" height="11.5" rx="2" />
      <path d="M10 9V6.5h4V9M12 6.5V3.5h3" />
    </>
  ),
  '🔨': (
    <>
      <path d="M13.5 9.5 5 18a1.5 1.5 0 0 0 2 2l8.5-8.5" />
      <path d="M12 6.5 15 3.5l5.5 5.5-3 3z" />
    </>
  ),
  '🔧': <path d="M14.5 4a4.5 4.5 0 0 0-4.2 6.1L4.5 16a2 2 0 0 0 2.8 2.8l5.9-5.8A4.5 4.5 0 0 0 19.5 9l-2.6 2.5-2.6-.7-.7-2.6L16.1 5.6A4.5 4.5 0 0 0 14.5 4z" />,
  '💊': (
    <>
      <rect x="2.8" y="8.5" width="18.4" height="7" rx="3.5" transform="rotate(-45 12 12)" />
      <path d="m9.5 9.5 5 5" />
    </>
  ),
  '👕': <path d="M9 4 4 6.5l1.5 4L8 9.5V20h8V9.5l2.5 1 1.5-4L15 4a3 3 0 0 1-6 0z" />,
  '🛋': (
    <>
      <path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3" />
      <path d="M3.5 12.5a1.5 1.5 0 0 1 3 0V14h11v-1.5a1.5 1.5 0 0 1 3 0V17h-17zM5.5 17v2M18.5 17v2" />
    </>
  ),
  '🧺': (
    <>
      <path d="M3.5 10h17l-2 9.5h-13z" />
      <path d="M7 10l3-5.5M17 10l-3-5.5M9 13v3.5M12 13v3.5M15 13v3.5" />
    </>
  ),
  '📝': (
    <>
      <path d="M14 3.5H6.5A1.5 1.5 0 0 0 5 5v14a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8.5z" />
      <path d="M14 3.5v5h5M8.5 12.5h7M8.5 16h5" />
    </>
  ),
  '📄': (
    <>
      <path d="M14 3.5H6.5A1.5 1.5 0 0 0 5 5v14a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8.5z" />
      <path d="M14 3.5v5h5M8.5 13h7M8.5 16.5h7" />
    </>
  ),
  '📋': (
    <>
      <rect x="5" y="5" width="14" height="16" rx="2" />
      <path d="M9 5V3.5h6V5M8.5 11h7M8.5 15h5" />
    </>
  ),
  '📌': (
    <>
      <path d="M9 3.5h6M10 3.5v5.5l-3 3.5h10l-3-3.5V3.5" />
      <path d="M12 12.5v8" />
    </>
  ),
  '📍': (
    <>
      <path d="M12 21s-6-5.7-6-11a6 6 0 0 1 12 0c0 5.3-6 11-6 11z" />
      <circle cx="12" cy="10" r="2.2" />
    </>
  ),
  '📒': (
    <>
      <path d="M6 3.5h11.5a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6z" />
      <path d="M6 3.5v17M4 7.5h4M4 12h4M4 16.5h4M11 8h5" />
    </>
  ),
  '⚙': (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
    </>
  ),
  '🏖': (
    <>
      <path d="M4 20.5h16" />
      <path d="M12 20.5 9.5 9M4 10a8 6 0 0 1 14-4.5z" />
    </>
  ),
  '📶': <path d="M5 20v-3M9.5 20v-6.5M14 20v-10M18.5 20V6" />,
  '☑': (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  '🔍': (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  '🧽': (
    <>
      <rect x="3.5" y="7" width="17" height="11" rx="3" />
      <path d="M3.5 11.5h17" />
      <path d="M8 14.8h.01M12 15h.01M16 14.6h.01" strokeWidth="2.4" />
    </>
  ),
}

// Variationszeichen (U+FE0F) entfernen, damit "✏️" und "✏" dasselbe Symbol finden
const key = (emoji: string) => emoji.replace(/️/g, '')

export const hasLineIcon = (emoji: string) => key(emoji) in LINE

export const useIconStyle = (): IconStyle => useSyncExternalStore(subscribeIconStyle, getIconStyle)

export function LineIcon({ emoji, className }: { emoji: string; className?: string }) {
  return (
    <svg
      className={className ? `ico ${className}` : 'ico'}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {LINE[key(emoji)]}
    </svg>
  )
}

// Zeigt ein Symbol im gewählten Stil. Emojis ohne Linien-Variante bleiben Emojis.
export default function Icon({ e, className }: { e: string; className?: string }) {
  const style = useIconStyle()
  if (style === 'line' && hasLineIcon(e)) return <LineIcon emoji={e} className={className} />
  return <>{e}</>
}

// Für Stellen, die nur Text können (z. B. <option>): im reduzierten Stil ohne Symbol
export function useIconText() {
  const style = useIconStyle()
  return (emoji: string, text: string) => (style === 'line' ? text : `${emoji} ${text}`)
}
