import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Shop } from './route'

const HOLD_MS = 350
const MOVE_TOLERANCE = 8

type Props = {
  shops: Shop[]
  activeId: string
  onChoose: (id: string) => void
  onReorder: (ids: string[]) => void
  onAdd: () => void
}

/** Ladenleiste: antippen = auswählen, gedrückt halten und ziehen = Reihenfolge der Tour ändern. */
export default function ShopChips({ shops, activeId, onChoose, onReorder, onAdd }: Props) {
  const [preview, setPreview] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const rowRef = useRef<HTMLDivElement>(null)
  const press = useRef<{ id: string; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const dragging = useRef(false)
  const suppressClick = useRef(false)
  const previewRef = useRef<string[] | null>(null)
  const listeners = useRef<(() => void) | null>(null)

  const ids = preview ?? shops.map((s) => s.id)
  const byId = new Map(shops.map((s) => [s.id, s]))

  // Während des Ziehens darf die Leiste nicht scrollen (muss ein nicht-passiver Listener sein)
  useEffect(() => {
    const el = rowRef.current
    if (!el) return
    const block = (e: TouchEvent) => {
      if (dragging.current) e.preventDefault()
    }
    el.addEventListener('touchmove', block, { passive: false })
    return () => el.removeEventListener('touchmove', block)
  }, [])

  function down(e: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (shops.length < 2 || e.button > 0) return
    // Auf das ganze Fenster hören: Beim Umsortieren verschiebt React die Knöpfe im DOM,
    // dabei ginge eine Zeiger-Bindung an den Knopf verloren.
    const onMove = (ev: PointerEvent) => move(ev)
    const onUp = () => up()
    const onCancel = () => cancel()
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    listeners.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
    press.current = {
      id,
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        dragging.current = true
        setDragId(id)
        setOrder(shops.map((s) => s.id))
        navigator.vibrate?.(15)
      }, HOLD_MS),
    }
  }

  function setOrder(next: string[] | null) {
    previewRef.current = next
    setPreview(next)
  }

  function move(e: PointerEvent) {
    const p = press.current
    if (!p) return
    if (!dragging.current) {
      // Bewegt sich der Finger vorher, ist es Scrollen, kein Verschieben
      if (Math.abs(e.clientX - p.x) > MOVE_TOLERANCE || Math.abs(e.clientY - p.y) > MOVE_TOLERANCE) cancel()
      return
    }
    const chips = [...(rowRef.current?.querySelectorAll<HTMLElement>('[data-shop]') ?? [])]
    const others = chips.filter((c) => c.dataset.shop !== p.id)
    let index = others.findIndex((c) => {
      const r = c.getBoundingClientRect()
      return e.clientX < r.left + r.width / 2
    })
    if (index < 0) index = others.length
    const next = others.map((c) => c.dataset.shop!)
    next.splice(index, 0, p.id)
    if (previewRef.current?.join() !== next.join()) setOrder(next)
  }

  function up() {
    const wasDragging = dragging.current
    const order = previewRef.current
    cancel()
    if (wasDragging) {
      // Den Klick, den der Browser nach dem Loslassen evtl. noch schickt, schlucken
      suppressClick.current = true
      setTimeout(() => (suppressClick.current = false), 100)
      if (order && order.join() !== shops.map((s) => s.id).join()) onReorder(order)
    }
  }

  function cancel() {
    if (press.current) clearTimeout(press.current.timer)
    press.current = null
    listeners.current?.()
    listeners.current = null
    dragging.current = false
    setDragId(null)
    setOrder(null)
  }

  return (
    <div className="chips scroll" ref={rowRef}>
      {ids.map((id) => {
        const s = byId.get(id)
        if (!s) return null
        const cls = ['chip', 'shop', id === activeId && 'active', id === dragId && 'dragging'].filter(Boolean).join(' ')
        return (
          <button
            key={id}
            data-shop={id}
            className={cls}
            onPointerDown={(e) => down(e, id)}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false
                return
              }
              onChoose(id)
            }}
          >
            {s.name}
            {id === activeId ? ' ▾' : ''}
          </button>
        )
      })}
      <button className="chip shop add" onClick={onAdd} aria-label="Laden hinzufügen">
        ＋ Laden
      </button>
    </div>
  )
}
