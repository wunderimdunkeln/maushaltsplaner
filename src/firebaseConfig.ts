// Firebase-Web-Konfiguration aus der Firebase Console
// (Projekteinstellungen → Allgemein → Meine Apps). Diese Werte sind nicht geheim.
export const firebaseConfig = {
  apiKey: 'AIzaSyB51sF81vJjR4EPQJjcXCFEtYJUdqxNSII',
  authDomain: 'maushaltsplaner.firebaseapp.com',
  projectId: 'maushaltsplaner',
  storageBucket: 'maushaltsplaner.firebasestorage.app',
  messagingSenderId: '549279657874',
  appId: '1:549279657874:web:e580ccd37b41263c195b4b',
}

// Öffentlicher Web-Push-Schlüssel (Firebase → Projekteinstellungen → Cloud Messaging → Web-Push-Zertifikate)
export const vapidKey = 'BMPQp3Lo6nOcGMP_0tVXMZIQwFcuZSLsvDExIf13vf76vrUG1VLlDWSw1IAiIBk22Y3bYLSNI7RZf-u9GGk1T7U'

export const isConfigured = !firebaseConfig.apiKey.startsWith('HIER')
