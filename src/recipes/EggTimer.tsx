import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSession } from '../session'
import {
  addMinute,
  checkExpired,
  deletePreset,
  formatDuration,
  formatTime,
  pauseTimer,
  remainingMs,
  resumeTimer,
  savePreset,
  startTimer,
  stopTimer,
  usePresets,
  useRunningTimers,
  type RunningTimer,
  type TimerPreset,
} from './timers'
import { useBack } from '../backButton'

// ---------- Ton ----------

let audio: AudioContext | null = null

/** Muss bei einem Tippen aufgerufen werden, sonst dürfen Browser (v. a. iPhone) später keinen Ton abspielen. */
function unlockAudio() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') audio.resume()
  } catch {
    // ohne Ton weiter
  }
}

function beep() {
  if (!audio) return
  const t0 = audio.currentTime
  for (let i = 0; i < 3; i++) {
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = 'sine'
    osc.frequency.value = 880
    gain.gain.setValueAtTime(0.0001, t0 + i * 0.25)
    gain.gain.exponentialRampToValueAtTime(0.5, t0 + i * 0.25 + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.25 + 0.18)
    osc.connect(gain).connect(audio.destination)
    osc.start(t0 + i * 0.25)
    osc.stop(t0 + i * 0.25 + 0.2)
  }
}

async function notifyDone(names: string[]) {
  // Nur nötig, wenn die App gerade im Hintergrund ist und Benachrichtigungen erlaubt sind
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return
  try {
    const reg = await navigator.serviceWorker.ready
    await reg.showNotification(`⏰ ${names.join(', ')} ${names.length > 1 ? 'sind' : 'ist'} fertig`, {
      body: 'Eieruhr im Maushalt',
      tag: 'eieruhr',
      requireInteraction: true,
      icon: '/icon-192-v3.png',
      badge: '/badge-96.png',
    } as NotificationOptions)
  } catch {
    // egal
  }
}

/** Sekundentakt, solange Timer laufen */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [active])
  return now
}

/**
 * Läuft immer (in der Startseite eingebunden): prüft Ablauf, klingelt, hält den Bildschirm an
 * und zeigt bei Ablauf ein Fenster über der ganzen App.
 */
export function TimerAlarm() {
  const timers = useRunningTimers()
  const ringing = timers.filter((t) => t.ringing)
  const active = timers.some((t) => t.endsAt != null)

  // Ablauf prüfen
  useEffect(() => {
    if (!timers.length) return
    const tick = () => {
      if (checkExpired()) {
        notifyDone(timers.filter((t) => !t.ringing && t.endsAt != null && t.endsAt <= Date.now()).map((t) => t.name))
      }
    }
    tick()
    const id = setInterval(tick, 500)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [timers])

  // Klingeln und vibrieren, bis gestoppt
  useEffect(() => {
    if (!ringing.length) return
    const ring = () => {
      beep()
      navigator.vibrate?.([300, 150, 300])
    }
    ring()
    const id = setInterval(ring, 1500)
    return () => {
      clearInterval(id)
      navigator.vibrate?.(0)
    }
  }, [ringing.length])

  // Bildschirm anlassen, solange ein Timer läuft (sonst schläft das Handy ein und die App pausiert)
  useEffect(() => {
    if (!active && !ringing.length) return
    let lock: WakeLockSentinel | null = null
    let cancelled = false
    const request = async () => {
      try {
        if (document.visibilityState === 'visible' && 'wakeLock' in navigator) {
          lock = await navigator.wakeLock.request('screen')
          if (cancelled) lock.release()
        }
      } catch {
        // nicht unterstützt
      }
    }
    request()
    document.addEventListener('visibilitychange', request)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', request)
      lock?.release().catch(() => {})
    }
  }, [active, ringing.length])

  if (!ringing.length) return null
  return (
    <div className="timer-alarm" role="alertdialog" aria-label="Timer abgelaufen">
      <div className="timer-alarm-box">
        <div className="timer-alarm-icon">⏰</div>
        {ringing.map((t) => (
          <div key={t.id} className="stack">
            <h2>{t.name} ist fertig!</h2>
            <div className="btn-row">
              <button className="primary" onClick={() => stopTimer(t.id)}>
                Stopp
              </button>
              <button onClick={() => addMinute(t.id)}>+1 Min.</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------- Knopf im Header + Fenster ----------

export function EggTimerButton({ compact }: { compact?: boolean }) {
  const [open, setOpen] = useState(false)
  useBack(open, () => setOpen(false))
  const timers = useRunningTimers()
  const now = useNow(timers.length > 0)
  const next = timers.filter((t) => !t.ringing).sort((a, b) => remainingMs(a, now) - remainingMs(b, now))[0]
  if (compact && !timers.length) return null
  return (
    <>
      <button
        className={`topbar-btn${timers.length ? ' running' : ''}`}
        aria-label="Eieruhr"
        onClick={() => {
          unlockAudio()
          setOpen(true)
        }}
      >
        <TimerIcon />
        {next && <span className="topbar-btn-time">{formatTime(remainingMs(next, now))}</span>}
      </button>
      {open && createPortal(<TimerSheet onClose={() => setOpen(false)} now={now} />, document.body)}
    </>
  )
}

function TimerIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3.5c-3.6 0-6.5 4.6-6.5 9.3a6.5 6.5 0 0 0 13 0c0-4.7-2.9-9.3-6.5-9.3z" />
      <path d="M12 10v3.6l2.2 1.4" />
    </svg>
  )
}

function TimerSheet({ onClose, now }: { onClose: () => void; now: number }) {
  const { household } = useSession()
  const hid = household?.id
  const presets = usePresets(hid)
  const timers = useRunningTimers()
  const [editing, setEditing] = useState<TimerPreset | 'new' | null>(null)
  const [quick, setQuick] = useState({ min: '', sec: '' })
  const sheet = useRef<HTMLDivElement>(null)

  // Zurück-Taste / Escape schließt das Fenster
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const start = (name: string, seconds: number) => {
    unlockAudio()
    startTimer(name, seconds)
  }
  const quickSeconds = (+quick.min || 0) * 60 + (+quick.sec || 0)

  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet stack" ref={sheet} role="dialog" aria-label="Eieruhr">
        <div className="sheet-head">
          <h2>Eieruhr</h2>
          <button className="link" onClick={onClose}>
            Fertig
          </button>
        </div>

        {timers.length > 0 && (
          <div className="stack">
            {timers.map((t) => (
              <RunningRow key={t.id} t={t} now={now} />
            ))}
          </div>
        )}

        <div className="field">
          Gespeicherte Timer
          {presets === null ? (
            <p className="muted small">Lädt …</p>
          ) : presets.length === 0 ? (
            <p className="muted small">Noch keine Timer gespeichert.</p>
          ) : (
            <div className="preset-list">
              {presets.map((p) => (
                <div key={p.id} className="preset">
                  <button className="preset-start" onClick={() => start(p.name, p.seconds)}>
                    <span className="preset-name">{p.name}</span>
                    <span className="muted small">{formatDuration(p.seconds)}</span>
                  </button>
                  <button className="icon-btn" aria-label={`${p.name} bearbeiten`} onClick={() => setEditing(p)}>
                    ✎
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {editing ? (
          <PresetForm
            key={editing === 'new' ? 'new' : editing.id}
            preset={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
            onSave={async (name, seconds) => {
              if (!hid) return
              const order = editing === 'new' ? Math.max(0, ...(presets ?? []).map((p) => p.order)) + 1 : editing.order
              await savePreset(hid, { name, seconds, order }, editing === 'new' ? undefined : editing.id)
              setEditing(null)
            }}
            onDelete={
              editing !== 'new' && hid
                ? async () => {
                    await deletePreset(hid, editing.id)
                    setEditing(null)
                  }
                : undefined
            }
          />
        ) : (
          <button onClick={() => setEditing('new')}>+ Neuen Timer speichern</button>
        )}

        <div className="field">
          Schnell-Timer (ohne Speichern)
          <div className="btn-row time-inputs">
            <input inputMode="numeric" placeholder="Min." value={quick.min} onChange={(e) => setQuick({ ...quick, min: e.target.value.replace(/\D/g, '') })} />
            <input inputMode="numeric" placeholder="Sek." value={quick.sec} onChange={(e) => setQuick({ ...quick, sec: e.target.value.replace(/\D/g, '') })} />
            <button
              className="primary"
              disabled={!quickSeconds}
              onClick={() => {
                start('Timer', quickSeconds)
                setQuick({ min: '', sec: '' })
              }}
            >
              Start
            </button>
          </div>
        </div>
        <p className="muted small">
          Solange ein Timer läuft, bleibt der Bildschirm an. Klingeln kann die Eieruhr nur, wenn die App geöffnet ist.
        </p>
      </div>
    </div>
  )
}

function RunningRow({ t, now }: { t: RunningTimer; now: number }) {
  const left = remainingMs(t, now)
  const paused = t.pausedLeft != null
  const pct = t.total ? Math.min(100, 100 - (left / (t.total * 1000)) * 100) : 100
  return (
    <div className={`running-timer${t.ringing ? ' ringing' : ''}`}>
      <div className="running-top">
        <span className="preset-name">{t.name}</span>
        <span className="running-time">{t.ringing ? 'Fertig!' : formatTime(left)}</span>
      </div>
      <div className="progress" aria-hidden>
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="btn-row">
        {!t.ringing && (
          <button onClick={() => (paused ? resumeTimer(t.id) : pauseTimer(t.id))}>{paused ? 'Weiter' : 'Pause'}</button>
        )}
        <button onClick={() => addMinute(t.id)}>+1 Min.</button>
        <button onClick={() => stopTimer(t.id)}>{t.ringing ? 'Stopp' : 'Abbrechen'}</button>
      </div>
    </div>
  )
}

function PresetForm({
  preset,
  onSave,
  onDone,
  onDelete,
}: {
  preset: TimerPreset | null
  onSave: (name: string, seconds: number) => Promise<void>
  onDone: () => void
  onDelete?: () => void
}) {
  const [name, setName] = useState(preset?.name ?? '')
  const [min, setMin] = useState(preset ? String(Math.floor(preset.seconds / 60)) : '')
  const [sec, setSec] = useState(preset && preset.seconds % 60 ? String(preset.seconds % 60) : '')
  const [busy, setBusy] = useState(false)
  const seconds = (+min || 0) * 60 + (+sec || 0)
  return (
    <div className="card stack preset-form">
      <label className="field">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Eier wachsweich" autoFocus />
      </label>
      <div className="row2">
        <label className="field">
          Minuten
          <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label className="field">
          Sekunden
          <input inputMode="numeric" value={sec} onChange={(e) => setSec(e.target.value.replace(/\D/g, ''))} />
        </label>
      </div>
      <button
        className="primary"
        disabled={busy || !name.trim() || !seconds}
        onClick={async () => {
          setBusy(true)
          try {
            await onSave(name.trim(), seconds)
          } finally {
            setBusy(false)
          }
        }}
      >
        Speichern
      </button>
      <div className="btn-row">
        <button onClick={onDone}>Abbrechen</button>
        {onDelete && (
          <button className="danger-btn" onClick={onDelete}>
            Löschen
          </button>
        )}
      </div>
    </div>
  )
}
