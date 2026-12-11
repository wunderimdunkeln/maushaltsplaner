import {
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth'
import { useState, type FormEvent } from 'react'
import { auth } from '../firebase'

const messages: Record<string, string> = {
  'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.',
  'auth/email-already-in-use': 'Diese E-Mail ist schon registriert. Bitte anmelden.',
  'auth/weak-password': 'Das Passwort braucht mindestens 6 Zeichen.',
  'auth/invalid-email': 'Das ist keine gültige E-Mail-Adresse.',
  'auth/popup-closed-by-user': 'Anmeldung abgebrochen.',
  'auth/missing-email': 'Bitte zuerst deine E-Mail-Adresse eintragen.',
  'auth/too-many-requests': 'Zu viele Versuche. Bitte später erneut versuchen.',
}
const toText = (e: unknown) =>
  messages[(e as { code?: string }).code ?? ''] ?? 'Etwas ist schiefgelaufen. Bitte erneut versuchen.'

export default function Login() {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState('')

  async function resetPassword() {
    setError('')
    setInfo('')
    if (!email.trim()) {
      setError('Bitte zuerst deine E-Mail-Adresse eintragen.')
      return
    }
    try {
      auth.languageCode = 'de'
      await sendPasswordResetEmail(auth, email.trim())
      setInfo(`Falls ein Konto zu ${email.trim()} existiert, ist eine E-Mail zum Zurücksetzen unterwegs. Schau auch im Spam-Ordner nach.`)
    } catch (err) {
      setError(toText(err))
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, email, password)
        if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() })
      } else {
        await signInWithEmailAndPassword(auth, email, password)
      }
    } catch (err) {
      setError(toText(err))
    } finally {
      setBusy(false)
    }
  }

  async function google() {
    setError('')
    try {
      await signInWithPopup(auth, new GoogleAuthProvider(), browserPopupRedirectResolver)
    } catch (err) {
      setError(toText(err))
    }
  }

  return (
    <main className="center">
      <img src="/icon-192-v3.png" alt="" width={80} height={80} />
      <h1>Maushaltsplaner</h1>
      <form className="card stack" onSubmit={submit}>
        {mode === 'register' && (
          <input placeholder="Dein Name" value={name} onChange={(e) => setName(e.target.value)} />
        )}
        <input
          type="email"
          placeholder="E-Mail"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <input
          type="password"
          placeholder="Passwort"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="error">{error}</p>}
        {info && <p className="muted small">{info}</p>}
        <button className="primary" disabled={busy}>
          {mode === 'login' ? 'Anmelden' : 'Konto erstellen'}
        </button>
        {mode === 'login' && (
          <button type="button" className="link small" style={{ alignSelf: "center" }} onClick={resetPassword}>
            Passwort vergessen?
          </button>
        )}
        <button type="button" onClick={google}>
          Mit Google anmelden
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login')
            setInfo('')
          }}
        >
          {mode === 'login' ? 'Noch kein Konto? Registrieren' : 'Schon ein Konto? Anmelden'}
        </button>
      </form>
    </main>
  )
}
