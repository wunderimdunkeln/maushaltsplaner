// Sortieren im Gerät statt in der Firestore-Abfrage.
// Grund: Für dieselbe Sammlung läuft schon ein Listener für die Tab-Zähler (src/changeCounts.ts).
// Gleiche Abfragen teilt sich Firestore, also wird jede Sammlung nur einmal geladen statt zweimal.

/** Zeitstempel als Millisekunden; noch nicht bestätigte (ausstehende) Zeitstempel zählen als „jetzt“ */
export function millis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value) {
    const fn = (value as { toMillis: unknown }).toMillis
    if (typeof fn === 'function') return fn.call(value) as number
  }
  return Date.now()
}

/** Optionen für d.data(): ausstehende serverTimestamp()-Werte als Schätzwert statt null liefern */
export const ESTIMATE = { serverTimestamps: 'estimate' } as const
