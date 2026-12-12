import { useState, type ReactNode } from 'react'
import Icon from '../components/Icon'
import { useDeepLink } from '../deepLink'
import Board from './Board'
import Knowledge from './Knowledge'
import './household.css'

type Sub = 'pinnwand' | 'wissen' | 'einstellungen'
const SUBS: { id: Sub; label: string; icon: string }[] = [
  { id: 'pinnwand', label: 'Pinnwand', icon: '📌' },
  { id: 'wissen', label: 'Wissen', icon: '📒' },
  { id: 'einstellungen', label: 'Einstellungen', icon: '⚙️' },
]

/** Haushalt-Tab: Pinnwand, Haushaltswissen und Einstellungen */
export default function HouseholdTab({ settings }: { settings: ReactNode }) {
  const [sub, setSubState] = useState<Sub>(() => (sessionStorage.getItem('household-sub') as Sub) || 'pinnwand')
  const [openInfo, setOpenInfo] = useState<string | null>(null)
  const setSub = (s: Sub) => {
    setSubState(s)
    sessionStorage.setItem('household-sub', s)
  }
  // #haushalt/pinnwand, #haushalt/einstellungen, #haushalt/wissen/<id>
  useDeepLink('haushalt', (rest) => {
    const [s, id] = rest.split('/')
    if (s === 'pinnwand' || s === 'wissen' || s === 'einstellungen') setSub(s)
    if (s === 'wissen' && id) setOpenInfo(id)
  })
  return (
    <div className="stack">
      <div className="segmented household-tabs" role="tablist">
        {SUBS.map((s) => (
          <button key={s.id} role="tab" aria-selected={sub === s.id} className={sub === s.id ? 'active' : ''} onClick={() => setSub(s.id)}>
            <Icon e={s.icon} /> {s.label}
          </button>
        ))}
      </div>
      {sub === 'pinnwand' && <Board />}
      {sub === 'wissen' && <Knowledge openId={openInfo} onOpened={() => setOpenInfo(null)} />}
      {sub === 'einstellungen' && settings}
    </div>
  )
}
