// Firebase-Web-Konfiguration aus der Firebase Console
// (Projekteinstellungen → Allgemein → Meine Apps). Diese Werte sind nicht geheim.
export const firebaseConfig = {
  apiKey: 'HIER_EINTRAGEN',
  authDomain: 'HIER_EINTRAGEN',
  projectId: 'HIER_EINTRAGEN',
  storageBucket: 'HIER_EINTRAGEN',
  messagingSenderId: 'HIER_EINTRAGEN',
  appId: 'HIER_EINTRAGEN',
}

export const isConfigured = !firebaseConfig.apiKey.startsWith('HIER')
