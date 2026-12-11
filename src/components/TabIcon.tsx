// Reduzierte Linien-Icons für die Tab-Leiste, im Stil des App-Symbols (abgerundet, einfarbig)
const paths: Record<string, React.ReactNode> = {
  shopping: (
    <>
      <path d="M3 4h2.2l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.5-1.2L20 8H6.2" />
      <circle cx="9.5" cy="19.5" r="1.3" />
      <circle cx="16.5" cy="19.5" r="1.3" />
    </>
  ),
  recipes: (
    <>
      <path d="M4 11h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z" />
      <path d="M2.5 11h19" />
      <path d="M9 7.5c0-1.2 1-1.5 1-2.7M14 7.5c0-1.2 1-1.5 1-2.7" />
    </>
  ),
  tasks: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <path d="m8 12.3 2.7 2.7L16 9.5" />
    </>
  ),
  costs: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15 8.6a4 4 0 1 0 0 6.8M7.5 11h5.5M7.5 13.2h5" />
    </>
  ),
  settings: (
    <>
      <path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z" />
      <circle cx="10.4" cy="14" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="13.6" cy="14" r="1.1" fill="currentColor" stroke="none" />
      <path d="M9.8 20.5v-3.2a2.2 2.2 0 0 1 4.4 0v3.2" />
    </>
  ),
}

export default function TabIcon({ id }: { id: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[id]}
    </svg>
  )
}
