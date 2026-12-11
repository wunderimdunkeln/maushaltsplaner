import { initializeApp } from 'firebase/app'
import {
  browserLocalPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth'
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore'
import { firebaseConfig } from './firebaseConfig'

export const app = initializeApp(firebaseConfig)
// Anmeldung dauerhaft auf dem Gerät speichern (IndexedDB, notfalls localStorage)
// (Der Google-Popup-Code wird erst auf der Anmeldeseite geladen, das spart Startzeit.)
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
})

// Browser bitten, die gespeicherten Daten (Login, Offline-Cache) nicht automatisch zu löschen
navigator.storage?.persist?.().catch(() => {})
// Offline-Cache: Listen funktionieren auch ohne Netz (z. B. im Supermarkt)
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
})
