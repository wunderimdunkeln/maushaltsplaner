import { collection, deleteField, doc, getDocs, updateDoc, writeBatch } from 'firebase/firestore'
import Icon from '../components/Icon'
import { useEffect, useState } from 'react'
import { db } from '../firebase'
import { useSession, type Vacation } from '../session'
import { addDays, nextDue, today, type Task } from '../tasks/schedule'
import { navigateTo } from '../deepLink'
import './household.css'

const fmt = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })

export const vacationActive = (v: Vacation | null | undefined, now = today()) => !!v && v.from <= now && now <= v.to
const vacationUpcoming = (v: Vacation | null | undefined, now = today()) => !!v && now < v.from

/**
 * Nach dem Urlaub einmal die Aufgaben nachziehen: Was während des Urlaubs fällig gewesen wäre,
 * ist am ersten Tag danach dran (wiederkehrende Aufgaben mit festem Rhythmus am nächsten regulären Termin).
 * Läuft auf dem Gerät, das die App zuerst öffnet; ein zweiter Durchlauf findet nichts mehr.
 */
export async function resumeAfterVacation(hid: string, v: Vacation) {
  const back = addDays(v.to, 1)
  const snap = await getDocs(collection(db, 'households', hid, 'tasks'))
  const batch = writeBatch(db)
  let moved = 0
  for (const d of snap.docs) {
    const t = d.data() as Partial<Task>
    if (t.done || !t.due || t.due < v.from || t.due > v.to) continue
    const due =
      t.repeat && t.fixedRhythm
        ? (nextDue({ due: t.due, repeat: t.repeat, fixedRhythm: true, anchor: t.anchor ?? null }, addDays(back, -1)) ?? back)
        : back
    batch.update(d.ref, { due })
    moved++
  }
  batch.update(doc(db, 'households', hid), { 'vacation.resumed': true })
  await batch.commit()
  return moved
}

/** Beim App-Start prüfen, ob ein Urlaub vorbei ist und die Aufgaben nachgezogen werden müssen */
export function useVacationResume() {
  const { household } = useSession()
  const v = household?.vacation
  const hid = household?.id
  const due = !!v && !v.resumed && today() > v.to
  useEffect(() => {
    if (!hid || !v || !due) return
    resumeAfterVacation(hid, v).catch(() => {})
    // nur einmal pro Urlaub; v.to/v.from bestimmen den Urlaub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hid, due, v?.from, v?.to])
}

/** Hinweis oben im Aufgaben-Tab */
export function VacationBanner() {
  const { household } = useSession()
  const v = household?.vacation
  if (!v || v.resumed || !(vacationActive(v) || vacationUpcoming(v))) return null
  return (
    <button className="hint vacation-banner" onClick={() => navigateTo('haushalt', 'einstellungen')}>
      <Icon e="🏖️" /> {vacationActive(v) ? `Urlaub bis ${fmt(v.to)}` : `Urlaub ab ${fmt(v.from)} bis ${fmt(v.to)}`}:{' '}
      {v.pauseReminders ? 'Aufgaben und Erinnerungen pausiert.' : 'Aufgaben pausiert.'} Danach geht es mit dem ersten Tag
      zuhause weiter.
    </button>
  )
}

/** Einstellung im Haushalt-Tab */
export function VacationCard() {
  const { household } = useSession()
  const hid = household!.id
  const v = household?.vacation
  const now = today()
  const current = v && !v.resumed && now <= v.to ? v : null
  const [from, setFrom] = useState(current?.from ?? now)
  const [to, setTo] = useState(current?.to ?? addDays(now, 7))
  const [pauseReminders, setPause] = useState(current?.pauseReminders ?? true)
  const [info, setInfo] = useState('')
  const ref = doc(db, 'households', hid)

  async function save() {
    if (to < from) return setInfo('Das Ende liegt vor dem Anfang.')
    await updateDoc(ref, { vacation: { from, to, pauseReminders, resumed: false } })
    setInfo('Urlaub eingetragen.')
  }

  async function end() {
    if (!current) return
    if (current.from >= now) {
      // Noch nicht angefangen: einfach streichen
      await updateDoc(ref, { vacation: deleteField() })
      setInfo('Urlaub gestrichen.')
      return
    }
    const ended = { ...current, to: addDays(now, -1) }
    await updateDoc(ref, { vacation: ended })
    const moved = await resumeAfterVacation(hid, ended)
    setInfo(moved ? `Willkommen zurück! ${moved === 1 ? '1 Aufgabe ist' : `${moved} Aufgaben sind`} ab heute dran.` : 'Willkommen zurück!')
  }

  return (
    <section className="card stack">
      <h2><Icon e="🏖️" /> Urlaub</h2>
      {current ? (
        <p className="small">
          {vacationActive(current) ? 'Ihr seid im Urlaub' : 'Geplant'}: {fmt(current.from)} bis {fmt(current.to)}.{' '}
          {current.pauseReminders ? 'Aufgaben und Erinnerungen sind pausiert.' : 'Aufgaben sind pausiert.'}
        </p>
      ) : (
        <p className="muted small">
          Während des Urlaubs gibt es keine Erinnerungen an Aufgaben. Was in der Zeit fällig wäre, ist am ersten Tag danach
          dran, statt sich als „überfällig“ zu stapeln.
        </p>
      )}
      <div className="row2">
        <label className="field">
          Von
          <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </label>
        <label className="field">
          Bis
          <input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </label>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', textAlign: 'left' }}>
        <input type="checkbox" style={{ width: 'auto' }} checked={pauseReminders} onChange={(e) => setPause(e.target.checked)} />
        <span>Auch Erinnerungen mit Uhrzeit pausieren</span>
      </label>
      <button className="primary" onClick={() => save().catch(() => setInfo('Das hat nicht geklappt.'))}>
        {current ? 'Urlaub ändern' : 'Urlaub eintragen'}
      </button>
      {current && (
        <button onClick={() => end().catch(() => setInfo('Das hat nicht geklappt.'))}>
          {current.from >= now ? 'Urlaub streichen' : 'Urlaub jetzt beenden'}
        </button>
      )}
      {info && <p className="small">{info}</p>}
    </section>
  )
}
