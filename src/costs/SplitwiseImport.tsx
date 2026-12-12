import { useIconText } from '../components/Icon'
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore'
import { useMemo, useState, type ChangeEvent } from 'react'
import { db } from '../firebase'
import { balances, formatEuro, settleUp, type Expense, type ExpenseGroup } from './money'
import { noteCost } from './notify'
import { parseSplitwise, type SplitwiseFile } from './splitwise'

type Props = {
  hid: string
  me: string
  members: string[]
  nameOf: (uid: string) => string
  groups: ExpenseGroup[]
  /** Bereits vorhandene Einträge, um Doppelte zu erkennen */
  existing: Expense[]
  onDone: (groupId: string) => void
  onCancel: () => void
}

const NEW = '__new__'

const dupKey = (e: Pick<Expense, 'date' | 'amount' | 'title' | 'paidBy' | 'kind'>) =>
  [e.date, e.amount, e.paidBy, e.kind === 'settlement' ? '' : e.title.trim().toLowerCase().replace(/\s+/g, ' ')].join('|')

/** Bestmögliche Zuordnung Splitwise-Name -> Mitglied: gleicher Vorname, sonst der Reihe nach */
function guessMapping(people: string[], members: string[], nameOf: (uid: string) => string): string[] {
  const first = (s: string) => s.trim().split(/\s+/)[0].toLowerCase()
  const result: string[] = people.map(() => '')
  const free = new Set(members)
  people.forEach((p, i) => {
    const hit = members.find((m) => free.has(m) && first(nameOf(m)) === first(p))
    if (hit) {
      result[i] = hit
      free.delete(hit)
    }
  })
  people.forEach((_, i) => {
    if (!result[i]) {
      const next = [...free][0]
      if (next) {
        result[i] = next
        free.delete(next)
      }
    }
  })
  return result
}

export default function SplitwiseImport({ hid, me, members, nameOf, groups, existing, onDone, onCancel }: Props) {
  const iconText = useIconText()
  const [file, setFile] = useState<SplitwiseFile | null>(null)
  const [error, setError] = useState('')
  const [mapping, setMapping] = useState<string[]>([])
  const [target, setTarget] = useState(NEW)
  const [groupName, setGroupName] = useState('Aus Splitwise')
  const [busy, setBusy] = useState(false)

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setError('')
    try {
      const parsed = parseSplitwise(await f.text())
      if (parsed.people.length > members.length)
        throw new Error(
          `In der Datei kommen ${parsed.people.length} Personen vor, euer Haushalt hat ${members.length}. Exportiere bitte eine Gruppe nur mit euch beiden.`,
        )
      if (parsed.rows.length === 0) throw new Error('In der Datei wurden keine Ausgaben gefunden.')
      setFile(parsed)
      setMapping(guessMapping(parsed.people, members, nameOf))
      setGroupName(f.name.replace(/\.csv$/i, '').replace(/^export[\s_-]*\d*$/i, '') || 'Aus Splitwise')
    } catch (err) {
      setFile(null)
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const mappingOk = file !== null && mapping.every((m) => m) && new Set(mapping).size === mapping.length

  // Vorschau als echte Ausgaben, damit Saldo und Gegenprüfung dieselbe Rechnung nutzen wie die App
  const expenses = useMemo((): Omit<Expense, 'id'>[] => {
    if (!file || !mappingOk) return []
    return file.rows.map((r) => ({
      kind: r.isPayment ? 'settlement' : 'expense',
      title: r.isPayment ? 'Ausgleich' : r.title,
      amount: r.amount,
      paidBy: mapping[r.payer],
      shares: Object.fromEntries(r.shares.map((s, i) => [mapping[i], s]).filter(([, s]) => (s as number) > 0)),
      category: r.category,
      splitMode: 'exact',
      date: r.date,
      createdBy: me,
    }))
  }, [file, mapping, mappingOk, me])

  // Doppelte erkennen: gleiches Datum, Betrag, Titel und Zahler wie ein vorhandener Eintrag (egal in welcher Gruppe)
  const { fresh, duplicates } = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of existing) counts.set(dupKey(e), (counts.get(dupKey(e)) ?? 0) + 1)
    const fresh: typeof expenses = []
    let duplicates = 0
    for (const e of expenses) {
      const n = counts.get(dupKey(e)) ?? 0
      if (n > 0) {
        counts.set(dupKey(e), n - 1)
        duplicates++
      } else fresh.push(e)
    }
    return { fresh, duplicates }
  }, [expenses, existing])

  const preview = useMemo(() => {
    const net = balances(expenses as Expense[], members)
    const matchesFile =
      !file?.total || file.people.every((_, i) => (net[mapping[i]] ?? 0) === file.total![i])
    return { transfers: settleUp(net), matchesFile }
  }, [expenses, members, file, mapping])

  const otherCurrencies = file ? [...new Set(file.rows.map((r) => r.currency))].filter((c) => c !== 'EUR') : []
  const payments = fresh.filter((e) => e.kind === 'settlement').length

  async function runImport() {
    if (!file || !mappingOk) return
    setBusy(true)
    try {
      let groupId = target
      if (target === NEW) {
        const ref = doc(collection(db, 'households', hid, 'expenseGroups'))
        const b = writeBatch(db)
        b.set(ref, { name: groupName.trim() || 'Aus Splitwise', icon: '📥', createdAt: serverTimestamp() })
        await b.commit()
        groupId = ref.id
      }
      const col = collection(db, 'households', hid, 'expenses')
      // Firestore erlaubt höchstens 500 Schreibvorgänge pro Paket
      for (let i = 0; i < fresh.length; i += 400) {
        const b = writeBatch(db)
        for (const e of fresh.slice(i, i + 400))
          b.set(doc(col), { ...e, groupId, importedFrom: 'splitwise', createdAt: serverTimestamp() })
        await b.commit()
      }
      noteCost(hid, {
        type: 'imported',
        count: fresh.length,
        group: target === NEW ? groupName.trim() || 'Aus Splitwise' : (groups.find((g) => g.id === target)?.name ?? ''),
      })
      onDone(groupId)
    } catch (err) {
      setError(`Import fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`)
      setBusy(false)
    }
  }

  return (
    <div className="card stack costs-form">
      <h2>Aus Splitwise importieren</h2>
      <p className="muted small">
        In Splitwise die Gruppe öffnen und „Exportieren“ bzw. „Als Tabelle exportieren“ wählen. Die CSV-Datei hier
        auswählen.
      </p>
      <input type="file" accept=".csv,text/csv,text/comma-separated-values" onChange={pick} />
      {error && <p className="error small">{error}</p>}

      {file && (
        <>
          <label className="field-label">Wer ist wer?</label>
          <div className="stack split-list">
            {file.people.map((p, i) => (
              <div key={p} className="split-row">
                <span className="split-name">{p}</span>
                <select
                  value={mapping[i]}
                  onChange={(e) => setMapping(mapping.map((m, j) => (j === i ? e.target.value : m)))}
                >
                  {members.map((m) => (
                    <option key={m} value={m}>
                      {m === me ? `Ich (${nameOf(m)})` : nameOf(m)}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          {!mappingOk && <p className="error small">Bitte jeder Person ein anderes Haushaltsmitglied zuordnen.</p>}

          <label className="field-label">In welche Gruppe?</label>
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value={NEW}>Neue Gruppe anlegen</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {iconText(g.icon, g.name)}
              </option>
            ))}
          </select>
          {target === NEW && (
            <input placeholder="Name der neuen Gruppe" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
          )}

          {mappingOk && (
            <section className="import-summary stack">
              <p>
                <strong>{fresh.length - payments}</strong> neue Ausgaben
                {payments > 0 && (
                  <>
                    {' '}
                    und <strong>{payments}</strong> Ausgleichszahlungen
                  </>
                )}{' '}
                vom {new Date(`${file.rows[0].date}T12:00:00`).toLocaleDateString('de-DE')} bis{' '}
                {new Date(`${file.rows[file.rows.length - 1].date}T12:00:00`).toLocaleDateString('de-DE')}
              </p>
              {fresh.length === 0 && <p className="get">Alles aus dieser Datei ist schon in der App. ✓</p>}
              {duplicates > 0 && (
                <p className="small">
                  {duplicates} {duplicates === 1 ? 'Eintrag ist' : 'Einträge sind'} schon in der App und{' '}
                  {duplicates === 1 ? 'wird' : 'werden'} übersprungen.
                </p>
              )}
              <p>
                Saldo der Datei:{' '}
                {preview.transfers.length === 0
                  ? 'ausgeglichen'
                  : preview.transfers
                      .map((t) => `${nameOf(t.from)} schuldet ${nameOf(t.to)} ${formatEuro(t.amount)}`)
                      .join(', ')}
                {file.total && preview.matchesFile && <span className="get"> ✓ passt zu Splitwise</span>}
              </p>
              {file.total && !preview.matchesFile && (
                <p className="error small">Achtung: Der Saldo weicht von der Gesamtbilanz in der Datei ab.</p>
              )}
              {otherCurrencies.length > 0 && (
                <p className="error small">
                  Einige Einträge sind in {otherCurrencies.join(', ')}. Die App rechnet nur in Euro, die Beträge werden
                  unverändert übernommen.
                </p>
              )}
              {file.skipped.length > 0 && (
                <details className="small">
                  <summary>{file.skipped.length} Zeilen werden übersprungen</summary>
                  <ul>
                    {file.skipped.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
        </>
      )}

      <div className="form-actions">
        <button type="button" onClick={onCancel} disabled={busy}>
          Abbrechen
        </button>
        <button className="primary" disabled={!mappingOk || busy || fresh.length === 0 || (target === NEW && !groupName.trim())} onClick={runImport}>
          {busy ? 'Importiere …' : 'Importieren'}
        </button>
      </div>
    </div>
  )
}
