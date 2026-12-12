import type { VercelRequest, VercelResponse } from '@vercel/node'
import { initAdmin } from './_lib/admin.js'
import { isQuietNow, type QuietHours } from './_lib/quiet.js'
import { verifyUser } from './_lib/auth.js'
// Firebase-Admin wird erst im Handler geladen, damit Ladefehler als lesbare Meldung zurückkommen
let getFirestore: typeof import('firebase-admin/firestore').getFirestore
let FieldValue: typeof import('firebase-admin/firestore').FieldValue
let getMessaging: typeof import('firebase-admin/messaging').getMessaging

async function loadAdmin() {
  await initAdmin()
  ;({ getFirestore, FieldValue } = await import('firebase-admin/firestore'))
  ;({ getMessaging } = await import('firebase-admin/messaging'))
}

// Nur den Vornamen zeigen; bei einer E-Mail-Adresse den Teil vor dem @ (bis zum ersten Punkt)
function firstName(raw: string) {
  const base = raw.includes('@') ? raw.split('@')[0].split(/[._+-]/)[0] : raw.trim().split(/\s+/)[0]
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Jemand'
}

const list = (names: string[]) => {
  const shown = names.slice(0, 6).join(', ')
  return names.length > 6 ? `${shown} und ${names.length - 6} weitere` : shown
}
const euro = (cents: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format((Number(cents) || 0) / 100)
const cut = (s: unknown, n = 60) => (typeof s === 'string' ? s.trim().slice(0, n) : '')

type CostEvent = {
  type: 'added' | 'edited' | 'deleted' | 'settled' | 'imported'
  title?: string
  amount?: number
  share?: number
  fromSender?: boolean
  count?: number
  group?: string
}

/** Text für Kosten-Änderungen, aus Sicht der Person, die die Nachricht bekommt */
function costsMessage(who: string, events: CostEvent[]): { title: string; body: string } | null {
  const ev = events.filter((e) => e && typeof e.type === 'string').slice(0, 50)
  if (ev.length === 0) return null
  const inGroup = (e: CostEvent) => (cut(e.group, 40) ? ` (${cut(e.group, 40)})` : '')
  const line = (e: CostEvent): string => {
    switch (e.type) {
      case 'added':
        return `${cut(e.title)}: ${euro(e.amount ?? 0)}${e.share ? `, dein Anteil ${euro(e.share)}` : ''}${inGroup(e)}`
      case 'edited':
        return `Geändert: ${cut(e.title)}, jetzt ${euro(e.amount ?? 0)}${e.share ? `, dein Anteil ${euro(e.share)}` : ''}`
      case 'deleted':
        return `Gelöscht: ${cut(e.title)} (${euro(e.amount ?? 0)})`
      case 'settled':
        return e.fromSender
          ? `${who} hat dir ${euro(e.amount ?? 0)} gezahlt${inGroup(e)}`
          : `Deine Zahlung über ${euro(e.amount ?? 0)} wurde eingetragen${inGroup(e)}`
      case 'imported':
        return `${e.count ?? 0} Einträge aus Splitwise importiert${inGroup(e)}`
      default:
        return ''
    }
  }
  if (ev.length === 1) {
    const e = ev[0]
    const title =
      e.type === 'added'
        ? `${who} hat eine Ausgabe eingetragen`
        : e.type === 'edited'
          ? `${who} hat eine Ausgabe geändert`
          : e.type === 'deleted'
            ? `${who} hat eine Ausgabe gelöscht`
            : e.type === 'settled'
              ? e.fromSender
                ? `${who} hat ausgeglichen 💶`
                : `${who} hat deine Zahlung eingetragen`
              : `${who} hat Ausgaben importiert`
    const body =
      e.type === 'settled'
        ? e.fromSender
          ? `${euro(e.amount ?? 0)} an dich${inGroup(e)}`
          : `${euro(e.amount ?? 0)}${inGroup(e)}`
        : line(e).replace(/^(Geändert|Gelöscht): /, '')
    return { title, body }
  }
  const added = ev.filter((e) => e.type === 'added').length
  const title =
    added === ev.length ? `${who} hat ${added} Ausgaben eingetragen` : `${who} hat die Kosten aktualisiert`
  const lines = ev.map(line).filter(Boolean)
  const body = lines.slice(0, 5).join('\n') + (lines.length > 5 ? `\n… und ${lines.length - 5} weitere` : '')
  return { title, body }
}

const count = (n: number) => (n === 1 ? '1 Artikel' : `${n} Artikel`)

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  try {
    await loadAdmin()
    const uid = await verifyUser(req.headers.authorization)

    const { householdId, added = [], checked = [], costs = [], recipes = [], tasks = [], notes = [], test = false } = req.body as {
      householdId: string
      added?: string[]
      checked?: string[]
      costs?: CostEvent[]
      recipes?: string[]
      tasks?: string[]
      notes?: string[]
      test?: boolean
    }
    const db = getFirestore()

    // Test: an die eigenen Geräte senden und Details zurückgeben
    if (test) {
      const me = await db.doc(`users/${uid}`).get()
      const tokens = (me.get('fcmTokens') as string[] | undefined) ?? []
      if (!tokens.length) return res.status(200).json({ tokens: 0, sent: 0, errors: ['Kein Gerät registriert'] })
      const r = await getMessaging().sendEachForMulticast({
        tokens,
        data: { title: 'Test vom Maushaltsplaner', body: 'Benachrichtigungen funktionieren 🐭', url: '/' },
        webpush: { headers: { Urgency: 'high', TTL: '600' } },
      })
      return res.status(200).json({
        tokens: tokens.length,
        sent: r.successCount,
        errors: r.responses.filter((x) => x.error).map((x) => `${x.error!.code}: ${x.error!.message}`),
      })
    }
    const clean = (a: unknown[]) => a.filter((x): x is string => typeof x === 'string').map((s) => s.slice(0, 80)).slice(0, 50)
    const addedNames = clean(added)
    const checkedNames = clean(checked)
    const costEvents = Array.isArray(costs) ? costs : []
    const recipeNames = Array.isArray(recipes) ? clean(recipes) : []
    const taskNames = Array.isArray(tasks) ? clean(tasks) : []
    const noteTexts = Array.isArray(notes)
      ? notes.filter((x): x is string => typeof x === 'string').map((s) => s.slice(0, 120)).slice(0, 10)
      : []
    if (
      !householdId ||
      addedNames.length + checkedNames.length + costEvents.length + recipeNames.length + taskNames.length + noteTexts.length === 0
    )
      return res.status(204).end()

    const household = await db.doc(`households/${householdId}`).get()
    const members: string[] = household.get('members') ?? []
    if (!members.includes(uid)) return res.status(403).end()

    const sender = await db.doc(`users/${uid}`).get()
    const who = firstName((sender.get('displayName') as string) ?? '')

    let title: string
    let body: string
    let url = '/'
    const costsMsg = costsMessage(who, costEvents)
    const shoppingChanged = addedNames.length + checkedNames.length > 0
    const kinds = [shoppingChanged, recipeNames.length > 0, taskNames.length > 0, noteTexts.length > 0].filter(Boolean).length
    if (costsMsg) {
      ;({ title, body } = costsMsg)
      url = '/#kosten'
    } else if (kinds > 1) {
      // Mehrere Bereiche auf einmal: eine Nachricht mit je einer Zeile
      title = `${who} hat einiges eingetragen`
      body = [
        addedNames.length ? `Einkauf neu: ${list(addedNames)}` : '',
        checkedNames.length ? `Abgehakt: ${list(checkedNames)}` : '',
        recipeNames.length ? `Rezepte: ${list(recipeNames)}` : '',
        taskNames.length ? `Aufgaben: ${list(taskNames)}` : '',
        noteTexts.length ? `Pinnwand: ${noteTexts.join(' · ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    } else if (noteTexts.length) {
      title = `📌 ${who} hat ${noteTexts.length === 1 ? 'eine Notiz' : `${noteTexts.length} Notizen`} angeheftet`
      body = noteTexts.join('\n')
      url = '/#haushalt'
    } else if (recipeNames.length) {
      title =
        recipeNames.length === 1 ? `${who} hat ein neues Rezept angelegt` : `${who} hat ${recipeNames.length} neue Rezepte angelegt`
      body = list(recipeNames)
      url = '/#rezepte'
    } else if (taskNames.length) {
      title =
        taskNames.length === 1 ? `${who} hat eine neue Aufgabe angelegt` : `${who} hat ${taskNames.length} neue Aufgaben angelegt`
      body = list(taskNames)
      url = '/#aufgaben'
    } else if (addedNames.length && checkedNames.length) {
      title = `${who} hat die Einkaufsliste aktualisiert`
      body = `Neu: ${list(addedNames)}\nAbgehakt: ${list(checkedNames)}`
    } else if (addedNames.length) {
      title = `${who} hat ${count(addedNames.length)} hinzugefügt`
      body = list(addedNames)
    } else {
      title = `${who} hat ${count(checkedNames.length)} abgehakt`
      body = list(checkedNames)
    }

    // Alle Geräte der anderen Haushaltsmitglieder
    const others = members.filter((m) => m !== uid)
    const targets: { uid: string; token: string }[] = []
    for (const m of others) {
      const snap = await db.doc(`users/${m}`).get()
      if (isQuietNow(snap.get('quietHours') as QuietHours | undefined)) continue // Nachtruhe
      for (const token of (snap.get('fcmTokens') as string[] | undefined) ?? []) targets.push({ uid: m, token })
    }
    if (targets.length === 0) return res.status(200).json({ sent: 0 })

    const result = await getMessaging().sendEachForMulticast({
      tokens: targets.map((t) => t.token),
      data: { title, body, url },
      webpush: { headers: { Urgency: 'high', TTL: '86400' } },
    })

    // Abgelaufene Geräte-Tokens aufräumen
    await Promise.all(
      result.responses.map((r, i) => {
        const code = r.error?.code ?? ''
        if (code.includes('registration-token-not-registered') || code.includes('invalid-argument')) {
          return db.doc(`users/${targets[i].uid}`).update({ fcmTokens: FieldValue.arrayRemove(targets[i].token) })
        }
      }),
    )
    return res.status(200).json({ sent: result.successCount })
  } catch (e) {
    console.error(e)
    const msg = `${e instanceof Error ? e.message : String(e)} (Node ${process.version})`
    return res.status(500).json({ error: msg.slice(0, 300) })
  }
}
