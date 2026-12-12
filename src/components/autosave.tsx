import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

/**
 * Speichert Änderungen automatisch, kurz nachdem nicht mehr getippt wird.
 * `value` = aktueller Stand (null = gerade nicht speicherbar, z. B. leerer Titel).
 * Beim Schließen (Unmount) wird ein noch offener Stand sofort gespeichert.
 */
export function useAutoSave<T>(value: T | null, save: ((v: T) => Promise<void> | void) | undefined, delay = 700) {
  const saveRef = useRef(save)
  useLayoutEffect(() => {
    saveRef.current = save
  })
  const key = value == null || !save ? null : JSON.stringify(value)
  const baseline = useRef(key)
  const pending = useRef<{ key: string; value: T } | null>(null)
  const [state, setState] = useState<SaveState>('idle')

  const flush = useCallback(async () => {
    const p = pending.current
    if (!p || !saveRef.current) return
    pending.current = null
    baseline.current = p.key
    setState('saving')
    try {
      await saveRef.current(p.value)
      setState(pending.current ? 'pending' : 'saved')
    } catch (e) {
      console.error(e)
      setState('error')
    }
  }, [])

  useEffect(() => {
    if (key == null || key === baseline.current) {
      pending.current = null
      return
    }
    pending.current = { key, value: value as T }
    setState('pending')
    const t = setTimeout(flush, delay)
    return () => clearTimeout(t)
    // value steckt bereits in key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, delay, flush])

  // Beim Verlassen nichts verlieren
  useEffect(() => () => void flush(), [flush])

  return { state, flush }
}

export function SaveStatus({ state, invalid }: { state: SaveState; invalid?: string }) {
  const text =
    invalid ? invalid
    : state === 'pending' || state === 'saving' ? 'Wird gespeichert …'
    : state === 'saved' ? 'Gespeichert ✓'
    : state === 'error' ? 'Speichern fehlgeschlagen – bitte nochmal ändern'
    : 'Änderungen werden automatisch gespeichert'
  return <p className={`small save-status ${state === 'error' || invalid ? 'owe' : 'muted'}`}>{text}</p>
}
