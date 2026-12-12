import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import Icon from '../components/Icon'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../firebase'
import { useMembers } from '../members'
import { SaveStatus, useAutoSave } from '../components/autosave'
import { addDays, today } from '../tasks/schedule'
import './household.css'
import { useBack } from '../backButton'

export type InfoKind = 'wlan' | 'vertrag' | 'wohnung' | 'geraet' | 'sonst'
export type Info = {
  id: string
  title: string
  text: string
  kind: InfoKind
  /** Frist (JJJJ-MM-TT), z. B. Kündigungsfrist oder Garantieende */
  deadline: string | null
  /** So viele Tage vorher kommt eine Erinnerung */
  remindDays: number
}
type InfoDraft = Omit<Info, 'id'>

export const KINDS: { id: InfoKind; label: string; icon: string; deadline: string }[] = [
  { id: 'wlan', label: 'WLAN & Technik', icon: '📶', deadline: 'Frist' },
  { id: 'vertrag', label: 'Verträge & Abos', icon: '📄', deadline: 'Kündigen bis' },
  { id: 'wohnung', label: 'Wohnung', icon: '🏠', deadline: 'Frist' },
  { id: 'geraet', label: 'Geräte & Garantie', icon: '🔧', deadline: 'Garantie bis' },
  { id: 'sonst', label: 'Sonstiges', icon: '📝', deadline: 'Frist' },
]
export const kindOf = (k: string) => KINDS.find((x) => x.id === k) ?? KINDS[KINDS.length - 1]
const REMIND_OPTIONS = [7, 14, 30, 60, 90]
const empty = (): InfoDraft => ({ title: '', text: '', kind: 'vertrag', deadline: null, remindDays: 30 })

export function normalizeInfo(id: string, d: Record<string, unknown>): Info {
  return {
    id,
    title: String(d.title ?? ''),
    text: String(d.text ?? ''),
    kind: kindOf(String(d.kind ?? 'sonst')).id,
    deadline: (d.deadline as string) || null,
    remindDays: Number(d.remindDays ?? 30),
  }
}

const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })
function daysUntil(d: string) {
  return Math.round((new Date(`${d}T12:00:00`).getTime() - new Date(`${today()}T12:00:00`).getTime()) / 86_400_000)
}
function deadlineText(info: Info) {
  if (!info.deadline) return ''
  const n = daysUntil(info.deadline)
  const label = kindOf(info.kind).deadline
  if (n < 0) return `${label} ${fmt(info.deadline)} (vorbei)`
  if (n === 0) return `${label} heute!`
  if (n === 1) return `${label} morgen`
  if (n <= 60) return `${label} ${fmt(info.deadline)} (in ${n} Tagen)`
  return `${label} ${fmt(info.deadline)}`
}

/**
 * Erinnerung vor der Frist als normale Erinnerung (households/{id}/reminders) anlegen, damit sie zur Uhrzeit
 * per Push kommt. Feste ID „info-<id>“, so wird sie beim Ändern ersetzt und beim Löschen mitgelöscht.
 */
async function syncReminder(hid: string, id: string, info: InfoDraft, members: string[]) {
  const ref = doc(db, 'households', hid, 'reminders', `info-${id}`)
  const now = Date.now()
  let date = info.deadline ? addDays(info.deadline, -info.remindDays) : null
  // Erinnerungsdatum schon vorbei, Frist aber noch nicht: am Fristtag selbst erinnern
  if (date && new Date(`${date}T09:00:00`).getTime() <= now) date = info.deadline
  if (!info.deadline || !date || new Date(`${date}T09:00:00`).getTime() <= now) {
    await deleteDoc(ref).catch(() => {})
    return
  }
  const label = kindOf(info.kind).deadline
  await setDoc(ref, {
    title: `${kindOf(info.kind).icon} ${info.title}`,
    body: `${label} ${fmt(info.deadline)}`,
    date,
    time: '09:00',
    fireAt: new Date(`${date}T09:00:00`).getTime(),
    pending: members,
    done: false,
    source: 'info',
    createdAt: serverTimestamp(),
  })
}

function InfoForm({
  initial,
  id,
  onDone,
  onCreate,
  onDelete,
}: {
  initial: InfoDraft
  id?: string
  onDone: () => void
  onCreate?: (d: InfoDraft) => Promise<void>
  onDelete?: () => void
}) {
  const { hid, members } = useMembers()
  const [d, setD] = useState<InfoDraft>(initial)
  const set = (patch: Partial<InfoDraft>) => setD((x) => ({ ...x, ...patch }))
  const valid = d.title.trim() !== ''
  const { state, flush } = useAutoSave(
    id && valid ? d : null,
    id
      ? async (v: InfoDraft) => {
          await updateDoc(doc(db, 'households', hid, 'infos', id), { ...v, title: v.title.trim(), updatedAt: serverTimestamp() })
          await syncReminder(hid, id, v, members)
        }
      : undefined,
  )
  const kind = kindOf(d.kind)
  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!valid) return
        if (onCreate) await onCreate({ ...d, title: d.title.trim() })
        else await flush()
        onDone()
      }}
    >
      <label className="field">
        Titel
        <input value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="z. B. WLAN, Handyvertrag, Waschmaschine" autoFocus={!id} />
      </label>
      <div className="chips">
        {KINDS.map((k) => (
          <button type="button" key={k.id} className={d.kind === k.id ? 'chip active' : 'chip'} onClick={() => set({ kind: k.id })}>
            <Icon e={k.icon} /> {k.label}
          </button>
        ))}
      </div>
      <label className="field">
        Inhalt
        <textarea
          rows={5}
          value={d.text}
          onChange={(e) => set({ text: e.target.value })}
          placeholder={
            d.kind === 'wlan'
              ? 'Netzwerk: …\nPasswort: …'
              : d.kind === 'vertrag'
                ? 'Anbieter, Kundennummer, Kosten, Laufzeit, Kündigungsfrist …'
                : d.kind === 'geraet'
                  ? 'Modell, Kaufdatum, Händler, Seriennummer …'
                  : 'Alles, was ihr euch merken wollt'
          }
        />
      </label>
      <div className="row2">
        <label className="field">
          {kind.deadline} (optional)
          <input type="date" value={d.deadline ?? ''} onChange={(e) => set({ deadline: e.target.value || null })} />
        </label>
        {d.deadline && (
          <label className="field">
            Erinnern
            <select value={d.remindDays} onChange={(e) => set({ remindDays: Number(e.target.value) })}>
              {REMIND_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n} Tage vorher
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {d.deadline && <p className="muted small">Ihr bekommt beide eine Benachrichtigung um 9 Uhr.</p>}
      {id ? (
        <>
          <SaveStatus state={state} invalid={valid ? undefined : 'Bitte einen Titel eingeben'} />
          <button className="primary">Fertig</button>
          {onDelete && (
            <button type="button" className="link small danger-btn" onClick={onDelete}>
              <Icon e="🗑️" /> Eintrag löschen
            </button>
          )}
        </>
      ) : (
        <div className="btn-row">
          <button type="button" onClick={onDone}>
            Abbrechen
          </button>
          <button className="primary" disabled={!valid}>
            Speichern
          </button>
        </div>
      )}
    </form>
  )
}

/** Inhalt direkt im aufgeklappten Eintrag bearbeiten; speichert beim Tippen */
function InfoTextEditor({ hid, info }: { hid: string; info: Info }) {
  const [text, setText] = useState(info.text)
  const { state } = useAutoSave(text, (t: string) =>
    updateDoc(doc(db, 'households', hid, 'infos', info.id), { text: t, updatedAt: serverTimestamp() }),
  )
  return (
    <>
      <textarea
        className="info-text"
        rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
        value={text}
        placeholder="Inhalt eintragen …"
        onChange={(e) => setText(e.target.value)}
      />
      {state !== 'idle' && <SaveStatus state={state} />}
    </>
  )
}

/** Haushaltswissen: WLAN, Verträge, Garantien … an einem Ort, mit Erinnerung vor Fristen */
export default function Knowledge({ openId, onOpened }: { openId?: string | null; onOpened?: () => void }) {
  const { hid, me, members } = useMembers()
  const [infos, setInfos] = useState<Info[]>([])
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [copied, setCopied] = useState('')
  useBack(editing !== null, () => setEditing(null))
  const col = collection(db, 'households', hid, 'infos')

  useEffect(
    () =>
      onSnapshot(collection(db, 'households', hid, 'infos'), (snap) => {
        setInfos(snap.docs.map((d) => normalizeInfo(d.id, d.data())))
        setLoaded(true)
      }),
    [hid],
  )
  // Aus der Suche geöffnet
  useEffect(() => {
    if (!openId || !loaded) return
    setOpen(openId)
    setEditing(null)
    onOpened?.()
    setTimeout(() => document.getElementById(`info-${openId}`)?.scrollIntoView({ block: 'center' }), 50)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, loaded])

  const soon = useMemo(
    () =>
      infos
        .filter((i) => i.deadline && daysUntil(i.deadline) >= 0 && daysUntil(i.deadline) <= 60)
        .sort((a, b) => a.deadline!.localeCompare(b.deadline!)),
    [infos],
  )
  const groups = useMemo(
    () =>
      KINDS.map((k) => ({
        ...k,
        items: infos.filter((i) => i.kind === k.id && !soon.includes(i)).sort((a, b) => a.title.localeCompare(b.title, 'de')),
      })).filter((g) => g.items.length > 0),
    [infos, soon],
  )

  async function create(d: InfoDraft) {
    const ref = await addDoc(col, { ...d, by: me, createdAt: serverTimestamp() })
    await syncReminder(hid, ref.id, d, members)
    setOpen(ref.id)
  }

  async function remove(info: Info) {
    if (!confirm(`„${info.title}“ löschen?`)) return
    setEditing(null)
    await deleteDoc(doc(col, info.id))
    await deleteDoc(doc(db, 'households', hid, 'reminders', `info-${info.id}`)).catch(() => {})
  }

  async function copy(info: Info) {
    try {
      await navigator.clipboard.writeText(info.text)
      setCopied(info.id)
      setTimeout(() => setCopied(''), 2000)
    } catch {
      // Zwischenablage nicht erlaubt
    }
  }

  if (editing === 'new') return <InfoForm initial={empty()} onDone={() => setEditing(null)} onCreate={create} />
  const edited = infos.find((i) => i.id === editing)
  if (edited) {
    const { id, ...draft } = edited
    return <InfoForm key={id} id={id} initial={draft} onDone={() => setEditing(null)} onDelete={() => remove(edited)} />
  }

  const row = (info: Info) => (
    <li key={info.id} id={`info-${info.id}`} className="info-item">
      <div className="info-row">
      <button className="info-head" onClick={() => setOpen(open === info.id ? null : info.id)} aria-expanded={open === info.id}>
        <span className="info-icon"><Icon e={kindOf(info.kind).icon} /></span>
        <span className="info-title">
          {info.title}
          {info.deadline && (
            <span className={daysUntil(info.deadline) >= 0 && daysUntil(info.deadline) <= 30 ? 'small info-deadline urgent' : 'muted small info-deadline'}>
              {deadlineText(info)}
            </span>
          )}
        </span>
        <span className="muted" aria-hidden>
          {open === info.id ? '⌃' : '⌄'}
        </span>
      </button>
      <button className="icon-btn info-edit-btn" aria-label={`${info.title} bearbeiten`} onClick={() => setEditing(info.id)}>
        <Icon e="✏️" />
      </button>
      </div>
      {open === info.id && (
        <div className="info-body stack">
          <InfoTextEditor hid={hid} info={info} />
          <div className="btn-row">
            {info.text && <button onClick={() => copy(info)}>{copied === info.id ? 'Kopiert ✓' : <><Icon e="📋" /> Kopieren</>}</button>}
            <button onClick={() => setEditing(info.id)}><Icon e="✏️" /> Titel, Art & Frist</button>
          </div>
        </div>
      )}
    </li>
  )

  return (
    <div className="stack">
      <button className="primary" onClick={() => setEditing('new')}>
        + Eintrag hinzufügen
      </button>
      {loaded && infos.length === 0 && (
        <p className="muted placeholder">
          Hier habt ihr WLAN-Passwort, Verträge, Kündigungsfristen und Garantien an einem Ort. Bei einer Frist erinnert euch die
          App rechtzeitig.
        </p>
      )}
      {soon.length > 0 && (
        <section>
          <h3 className="group-title"><Icon e="⏳" /> Bald fällig</h3>
          <ul className="list card">{soon.map(row)}</ul>
        </section>
      )}
      {groups.map((g) => (
        <section key={g.id}>
          <h3 className="group-title">
            <Icon e={g.icon} /> {g.label}
          </h3>
          <ul className="list card">{g.items.map(row)}</ul>
        </section>
      ))}
    </div>
  )
}
