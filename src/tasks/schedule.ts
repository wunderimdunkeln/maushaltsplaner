// Haushaltsaufgaben: Datenmodell und Rechenlogik (Wiederholung, Wechsel, Gruppierung).
// Datumswerte sind Texte im Format JJJJ-MM-TT (lokale Zeit), wie bei der Kostenteilung.

export type RepeatUnit = 'day' | 'week' | 'month'
export type Repeat = { every: number; unit: RepeatUnit }

/**
 * fixed  = immer dieselbe Person (assignee)
 * rotate = abwechselnd: nach dem Erledigen ist die nächste Person aus `rotation` dran
 * anyone = wer gerade Zeit hat
 */
export type AssignMode = 'fixed' | 'rotate' | 'anyone'

export type Task = {
  id: string
  title: string
  note: string
  /** Nächster Termin, null = ohne Datum */
  due: string | null
  /** null = einmalig */
  repeat: Repeat | null
  /** true: nächster Termin zählt ab dem Plan-Datum (fester Rhythmus), false: ab dem Tag des Erledigens */
  fixedRhythm: boolean
  /** Starttermin des festen Rhythmus (damit z. B. "jeden 31." nicht auf den 28. wandert) */
  anchor: string | null
  assignMode: AssignMode
  /** Wer gerade dran ist (null bei "wer Zeit hat") */
  assignee: string | null
  /** Reihenfolge beim Abwechseln */
  rotation: string[]
  /** Nur für einmalige Aufgaben: erledigt */
  done: boolean
  lastDone: { by: string; date: string } | null
  createdBy: string
}

export type TaskDraft = Omit<Task, 'id' | 'done' | 'lastDone'>

export type LogEntry = { id: string; taskId: string; title: string; by: string; date: string }

const pad = (n: number) => String(n).padStart(2, '0')
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const fromISO = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}
export const today = () => toISO(new Date())

export function addDays(date: string, days: number) {
  const d = fromISO(date)
  d.setDate(d.getDate() + days)
  return toISO(d)
}

/** Monate addieren; am Monatsende wird gekürzt (31. Jan + 1 Monat = 28./29. Feb) */
function addMonths(date: string, months: number) {
  const d = fromISO(date)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, last))
  return toISO(d)
}

export function addRepeat(date: string, r: Repeat, times = 1) {
  const n = r.every * times
  if (r.unit === 'day') return addDays(date, n)
  if (r.unit === 'week') return addDays(date, n * 7)
  return addMonths(date, n)
}

/** Termin nach dem Erledigen (oder Überspringen) am Tag `doneOn` */
export function nextDue(task: Pick<Task, 'due' | 'repeat' | 'fixedRhythm' | 'anchor'>, doneOn: string): string | null {
  if (!task.repeat) return task.due
  if (!task.fixedRhythm || !task.due) return addRepeat(doneOn, task.repeat)
  // Fester Rhythmus: vom Starttermin weiterzählen, bis der Termin nach dem bisherigen Termin
  // und nach heute liegt. So "wandern" Monatsenden nicht.
  const base = task.anchor && task.anchor <= task.due ? task.anchor : task.due
  const after = task.due > doneOn ? task.due : doneOn
  let i = 1
  let next = addRepeat(base, task.repeat, i)
  while (next <= after && i < 5000) next = addRepeat(base, task.repeat, ++i)
  return next
}

/** Wer ist als Nächstes dran, wenn `doneBy` die Aufgabe erledigt hat? */
export function nextAssignee(task: Pick<Task, 'assignMode' | 'assignee' | 'rotation'>, doneBy: string, members: string[]) {
  if (task.assignMode === 'anyone') return null
  if (task.assignMode === 'fixed') return task.assignee
  const order = task.rotation.filter((u) => members.includes(u))
  if (order.length === 0) return task.assignee
  // Hat jemand anderes übernommen, ist danach die Person nach ihr dran – so gleicht es sich aus.
  const from = order.includes(doneBy) ? doneBy : task.assignee
  const i = from ? order.indexOf(from) : -1
  return order[(i + 1) % order.length]
}

const units: Record<RepeatUnit, [string, string]> = {
  day: ['Tag', 'Tage'],
  week: ['Woche', 'Wochen'],
  month: ['Monat', 'Monate'],
}

export function repeatLabel(r: Repeat | null) {
  if (!r) return 'einmalig'
  if (r.every === 1) return { day: 'täglich', week: 'wöchentlich', month: 'monatlich' }[r.unit]
  if (r.every === 2 && r.unit === 'week') return 'alle 2 Wochen'
  return `alle ${r.every} ${units[r.unit][1]}`
}

export const unitLabel = (u: RepeatUnit, n: number) => units[u][n === 1 ? 0 : 1]

const weekday = (date: string) => fromISO(date).toLocaleDateString('de-DE', { weekday: 'long' })
const shortDate = (date: string) => fromISO(date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })

/** Termin lesbar: "heute", "morgen", "Freitag", "seit 3 Tagen", "12. Jan." */
export function dueLabel(due: string, now = today()) {
  const diff = Math.round((fromISO(due).getTime() - fromISO(now).getTime()) / 86_400_000)
  if (diff < -1) return `seit ${-diff} Tagen fällig`
  if (diff === -1) return 'seit gestern fällig'
  if (diff === 0) return 'heute'
  if (diff === 1) return 'morgen'
  if (diff < 7) return weekday(due)
  return shortDate(due)
}

/** Vergangenes Datum lesbar: "heute", "gestern", "vor 3 Tagen" */
export function agoLabel(date: string, now = today()) {
  const diff = Math.round((fromISO(now).getTime() - fromISO(date).getTime()) / 86_400_000)
  if (diff <= 0) return 'heute'
  if (diff === 1) return 'gestern'
  return `vor ${diff} Tagen`
}

export type Group = { id: string; label: string; tasks: Task[] }

/** Offene Aufgaben nach Termin gruppieren */
export function groupTasks(tasks: Task[], now = today()): Group[] {
  const groups: Group[] = [
    { id: 'overdue', label: 'Überfällig', tasks: [] },
    { id: 'today', label: 'Heute', tasks: [] },
    { id: 'week', label: 'Nächste 7 Tage', tasks: [] },
    { id: 'later', label: 'Später', tasks: [] },
    { id: 'nodate', label: 'Ohne Datum', tasks: [] },
  ]
  const in7 = addDays(now, 7)
  const sorted = [...tasks].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title))
  for (const t of sorted) {
    const g = !t.due ? 4 : t.due < now ? 0 : t.due === now ? 1 : t.due <= in7 ? 2 : 3
    groups[g].tasks.push(t)
  }
  return groups.filter((g) => g.tasks.length > 0)
}
