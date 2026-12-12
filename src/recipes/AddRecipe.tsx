import Icon from '../components/Icon'
import { useRef, useState } from 'react'
import { parseRecipeText } from './textParser'
import type { RecipeDraft } from './types'

type Props = {
  /** Ein einzelnes Rezept zum Prüfen im Editor öffnen */
  onDraft: (draft: RecipeDraft, hint?: string) => void
  /** Mehrere Rezepte aus einer Export-Datei */
  onMany: (drafts: RecipeDraft[]) => void
  initialText?: string
}

const SCREENSHOT_HINT =
  'Aus dem Screenshot erkannt. Bitte kurz prüfen: Texterkennung macht manchmal kleine Fehler, und die Aufteilung in Zutaten und Schritte ist geraten.'

export default function AddRecipe({ onDraft, onMany, initialText = '' }: Props) {
  const [text, setText] = useState(initialText)
  const [ocrProgress, setOcrProgress] = useState<number | null>(null)
  const [fileBusy, setFileBusy] = useState(false)
  const [error, setError] = useState('')
  const [showApps, setShowApps] = useState(false)
  const shotInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  async function fromScreenshots(list: FileList | null) {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|heic|webp)$/i.test(f.name))
    if (!files.length) return
    setError('')
    setOcrProgress(0)
    try {
      const { recognizeImages } = await import('./ocr')
      const recognized = await recognizeImages(files, setOcrProgress)
      const draft = parseRecipeText(recognized)
      if (!draft.title && !draft.ingredients.length && !draft.steps.length) {
        setError('Auf den Bildern wurde kaum Text erkannt. Versuch es mit einem schärferen Screenshot.')
        return
      }
      onDraft(draft, SCREENSHOT_HINT)
    } catch (e) {
      console.error(e)
      setError('Die Texterkennung hat nicht geklappt. Beim ersten Mal braucht sie Internet, um die Sprachdaten zu laden.')
    } finally {
      setOcrProgress(null)
      if (shotInput.current) shotInput.current.value = ''
    }
  }

  function fromText() {
    const draft = parseRecipeText(text)
    onDraft(draft, 'Aus dem Text übernommen. Bitte kurz prüfen, ob Zutaten und Schritte richtig aufgeteilt sind.')
  }

  async function fromFile(list: FileList | null) {
    const file = list?.[0]
    if (!file) return
    setError('')
    setFileBusy(true)
    try {
      const { importRecipeFile } = await import('./appImport')
      const drafts = await importRecipeFile(file)
      if (!drafts.length) setError('In der Datei wurden keine Rezepte gefunden. Welche App hast du benutzt? Dann kann ich das Format nachrüsten.')
      else if (drafts.length === 1) onDraft(drafts[0], 'Aus der Datei übernommen. Bitte kurz prüfen und speichern.')
      else onMany(drafts)
    } catch (e) {
      console.error(e)
      setError('Die Datei konnte nicht gelesen werden.')
    } finally {
      setFileBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <>
      <section className="card stack">
        <h2>Aus Screenshot</h2>
        <p className="muted small">
          Screenshots oder Fotos eines Rezepts auswählen, auch mehrere hintereinander (z. B. Zutaten und Zubereitung). Der
          Text wird direkt auf dem Handy erkannt.
        </p>
        <input
          ref={shotInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => fromScreenshots(e.target.files)}
        />
        <button className="primary" disabled={ocrProgress !== null} onClick={() => shotInput.current?.click()}>
          {ocrProgress === null ? <><Icon e="📷" /> Bilder auswählen</> : `Text wird erkannt … ${ocrProgress} %`}
        </button>
        {ocrProgress !== null && (
          <div className="progress" aria-hidden>
            <div style={{ width: `${ocrProgress}%` }} />
          </div>
        )}
      </section>

      <section className="card stack">
        <h2>Aus anderer Rezept-App</h2>
        <p className="muted small">
          Export-Datei auswählen, z. B. von Paprika, Mela, Crouton oder Recipe Keeper. Bei mehreren Rezepten kannst du
          auswählen, welche übernommen werden.
        </p>
        <input
          ref={fileInput}
          type="file"
          hidden
          onChange={(e) => fromFile(e.target.files)}
        />
        <button disabled={fileBusy} onClick={() => fileInput.current?.click()}>
          {fileBusy ? 'Datei wird gelesen …' : <><Icon e="📁" /> Datei auswählen</>}
        </button>
        <button className="link small" onClick={() => setShowApps(!showApps)}>
          {showApps ? 'Hilfe ausblenden' : 'Wie exportiere ich aus meiner App?'}
        </button>
        {showApps && (
          <ul className="muted small help-list">
            <li><b>Paprika:</b> Rezepte auswählen → Teilen/Exportieren → „Paprika-Format“ (.paprikarecipes).</li>
            <li><b>Mela:</b> Rezepte auswählen → Teilen → „Exportieren“ (.melarecipes).</li>
            <li><b>Crouton:</b> Einstellungen → Exportieren (.zip oder .crumb).</li>
            <li><b>Recipe Keeper:</b> Einstellungen → Exportieren → ZIP-Datei.</li>
            <li><b>Mealie, Tandoor, Nextcloud Kochbuch u. a.:</b> JSON- oder HTML-Export mit schema.org-Daten.</li>
            <li>
              <b>Andere Apps (Cookidoo, Chefkoch-App …):</b> Rezept als Text teilen oder kopieren und unten einfügen, oder
              einen Screenshot machen. Bei Rezepten mit Link geht auch der Link-Import oben.
            </li>
          </ul>
        )}
        {fileBusy && <p className="muted small">Bilder werden verkleinert, das kann bei vielen Rezepten etwas dauern.</p>}
      </section>

      <section className="card stack">
        <h2>Text einfügen</h2>
        <p className="muted small">Rezepttext aus einer Nachricht, Notiz oder App hier einfügen.</p>
        <textarea
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'Pfannkuchen\n\nZutaten\n250 g Mehl\n3 Eier\n\nZubereitung\nAlles verrühren …'}
        />
        <button disabled={!text.trim()} onClick={fromText}>
          Übernehmen
        </button>
      </section>

      {error && <p className="error">{error}</p>}
    </>
  )
}
