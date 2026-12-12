import { collection, onSnapshot, type DocumentData } from 'firebase/firestore'
import { useEffect, useRef, useState } from 'react'
import { db } from './firebase'

// Zählt pro Tab, wie viele Einträge sich seit dem letzten Besuch geändert haben.
// Eigene Änderungen (auf diesem Gerät) zählen nicht mit: Firestore meldet sie zuerst als
// "ausstehende Schreibvorgänge", die werden sofort als gesehen übernommen.

export type CountedTab = 'shopping' | 'recipes' | 'tasks' | 'costs'

const SOURCES: Record<CountedTab, string[]> = {
  shopping: ['shoppingItems'],
  recipes: ['recipes'],
  tasks: ['tasks'],
  costs: ['expenses', 'expenseGroups'],
}

type Baseline = { init: string[]; docs: Record<string, string> }

// Stabiler Fingerabdruck eines Dokuments (Feldreihenfolge egal)
function serialize(value: unknown): string {
  if (value && typeof value === 'object') {
    if ('toMillis' in value && typeof (value as { toMillis: unknown }).toMillis === 'function') {
      return `t${(value as { toMillis: () => number }).toMillis()}`
    }
    if (Array.isArray(value)) return `[${value.map(serialize).join(',')}]`
    const obj = value as Record<string, unknown>
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${k}:${serialize(obj[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'u'
}

// Nur ein kurzer Prüfwert (53 Bit) wird gespeichert, nicht der ganze Inhalt. Vorher landeten z. B.
// Rezeptfotos komplett im Gerätespeicher (localStorage, nur ca. 5 MB) und wurden bei jeder Änderung neu geschrieben.
function hash(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

const fingerprint = (data: DocumentData) => hash(serialize(data))

// v2: Prüfwerte statt Volltext. Alte Einträge (mhp-seen-…) werden einmalig gelöscht.
const storageKey = (uid: string, hid: string, tab: CountedTab) => `mhp-seen2-${uid}-${hid}-${tab}`
function dropOldBaselines() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith('mhp-seen-')) localStorage.removeItem(k)
    }
  } catch {
    // egal
  }
}

function load(uid: string, hid: string, tab: CountedTab): Baseline {
  try {
    const b = JSON.parse(localStorage.getItem(storageKey(uid, hid, tab)) ?? '')
    if (b && Array.isArray(b.init) && b.docs) return b
  } catch {
    // noch nichts gespeichert
  }
  return { init: [], docs: {} }
}

export function useChangeCounts(uid: string | undefined, hid: string | undefined, activeTab: string) {
  const [counts, setCounts] = useState<Record<CountedTab, number>>({ shopping: 0, recipes: 0, tasks: 0, costs: 0 })
  const activeRef = useRef(activeTab)
  const acceptRef = useRef<(tab: string) => void>(() => {})

  useEffect(() => {
    if (!uid || !hid) return
    dropOldBaselines()
    const tabs = Object.keys(SOURCES) as CountedTab[]
    const baselines = Object.fromEntries(tabs.map((t) => [t, load(uid, hid, t)])) as Record<CountedTab, Baseline>
    const current = Object.fromEntries(tabs.map((t) => [t, {} as Record<string, string>])) as Record<CountedTab, Record<string, string>>
    const ownPending = new Set<string>()
    const printsByColl: Record<string, Record<string, string>> = {}
    // Sammlungen, die schon einen vom Server bestätigten Stand geliefert haben. Vorher wird nicht
    // gezählt: Beim Neuladen kommen die Sammlungen nacheinander (und erst aus dem Gerätespeicher),
    // sonst gälten alle noch nicht geladenen Einträge kurz als "neu" bzw. "gelöscht".
    const ready = new Set<string>()
    const saveTimers: Partial<Record<CountedTab, ReturnType<typeof setTimeout>>> = {}

    const save = (tab: CountedTab) => {
      clearTimeout(saveTimers[tab])
      saveTimers[tab] = setTimeout(() => {
        try {
          localStorage.setItem(storageKey(uid, hid, tab), JSON.stringify(baselines[tab]))
        } catch {
          // Speicher voll: Zähler startet beim nächsten Mal neu
        }
      }, 500)
    }

    const recount = () => {
      const next = {} as Record<CountedTab, number>
      for (const tab of tabs) {
        if (!SOURCES[tab].every((c) => ready.has(c))) {
          next[tab] = 0
          continue
        }
        const cur = current[tab]
        const base = baselines[tab].docs
        let n = 0
        for (const k of Object.keys(cur)) if (base[k] !== cur[k]) n++
        for (const k of Object.keys(base)) if (!(k in cur)) n++
        next[tab] = n
      }
      setCounts(next)
    }

    // Alles im Tab als gesehen markieren
    const accept = (tab: string) => {
      if (!(tab in SOURCES) || document.visibilityState !== 'visible') return
      const t = tab as CountedTab
      // Wer den Tab ansieht, hat alles gesehen: Stand übernehmen (auch beim allerersten Start).
      // Nur für schon geladene Sammlungen, sonst würde ein noch leerer Stand den gespeicherten überschreiben.
      const base = baselines[t]
      for (const coll of SOURCES[t]) {
        if (!ready.has(coll)) continue
        const prefix = `${coll}/`
        if (!base.init.includes(coll)) base.init.push(coll)
        for (const k of Object.keys(base.docs)) if (k.startsWith(prefix)) delete base.docs[k]
        for (const [k, v] of Object.entries(current[t])) if (k.startsWith(prefix)) base.docs[k] = v
      }
      save(t)
      recount()
    }
    acceptRef.current = accept

    const unsubs = tabs.flatMap((tab) =>
      SOURCES[tab].map((coll) =>
        onSnapshot(
          collection(db, 'households', hid, coll),
          // Auch reine Metadaten-Wechsel (Cache → Server) melden, sonst kommt bei unverändertem
          // Datenstand nie eine "vom Server bestätigt"-Antwort und der Zähler bleibt uninitialisiert
          { includeMetadataChanges: true },
          (snap) => {
          if (!snap.metadata.fromCache) ready.add(coll)
          const prefix = `${coll}/`
          const cur = current[tab]
          for (const k of Object.keys(cur)) if (k.startsWith(prefix)) delete cur[k]
          // Nur geänderte Dokumente neu berechnen (Rezepte mit Fotos sind groß);
          // reine Metadaten-Wechsel liefern hier keine Änderungen
          const prints = (printsByColl[coll] ??= {})
          for (const ch of snap.docChanges()) {
            const key = prefix + ch.doc.id
            if (ch.type === 'removed') delete prints[key]
            else prints[key] = fingerprint(ch.doc.data() as DocumentData)
          }
          Object.assign(cur, prints)

          const base = baselines[tab]
          if (!base.init.includes(coll)) {
            // Erster Start: alles Vorhandene gilt als gesehen
            if (snap.metadata.fromCache) return recount()
            base.init.push(coll)
            for (const k of Object.keys(prints)) base.docs[k] = prints[k]
          } else {
            for (const ch of snap.docChanges()) {
              const key = prefix + ch.doc.id
              const own = ch.doc.metadata.hasPendingWrites || snap.metadata.hasPendingWrites || ownPending.has(key)
              if (!own) continue
              if (ch.type === 'removed') delete base.docs[key]
              else base.docs[key] = prints[key]
              // Bis zur Bestätigung durch den Server weiter als eigene Änderung behandeln
              if (ch.doc.metadata.hasPendingWrites || snap.metadata.hasPendingWrites) ownPending.add(key)
              else ownPending.delete(key)
            }
          }
          save(tab)
          if (activeRef.current === tab) accept(tab)
          else recount()
          },
        ),
      ),
    )

    const onVisible = () => accept(activeRef.current)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      unsubs.forEach((u) => u())
      document.removeEventListener('visibilitychange', onVisible)
      Object.values(saveTimers).forEach((t) => clearTimeout(t))
    }
  }, [uid, hid])

  useEffect(() => {
    activeRef.current = activeTab
    acceptRef.current(activeTab)
  }, [activeTab])

  return counts
}
