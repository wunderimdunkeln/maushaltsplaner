import Icon from '../components/Icon'
import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { db } from '../firebase'
import ListChips, { MAIN_LIST } from './ListChips'
import { useScrollReveal } from './useScrollReveal'
import { useDeepLink } from '../deepLink'
import { noteAdded, noteChecked, noteRemoved } from '../notifications'
import { useSession } from '../session'
import { ESTIMATE, millis } from '../sorting'
import { CATEGORIES, categoryOf, guessCategory, normalize, type CategoryId } from './categories'
import ShopChips from './ShopChips'
import SwipeItem from '../components/SwipeItem'
import { mergeQuantity, splitQuantity } from './quantity'
import { DEFAULT_SHOP, forgetCheck, homeShop, itemKey, learnCheck, movedValue, routeValue, sortShops, type Shop } from './route'
import { useBack } from '../backButton'

type Item = {
  id: string
  name: string
  category: CategoryId
  checked: boolean
  qty?: string
  need?: string
  createdBy?: string
  createdAt?: unknown
  /** Liste, auf der der Artikel steht; fehlt = Supermarkt-Liste */
  list?: string
}
// Gelöschte Artikel, damit „Rückgängig“ sie wiederherstellen kann
type Removed = { text: string; items: Item[] }
type SortMode = 'route' | 'category'
type HistoryEntry = { id: string; name: string; category: CategoryId; count: number }

export default function ShoppingList() {
  const { household, user, profile } = useSession()
  const topRef = useRef<HTMLDivElement>(null)
  const listsShown = useScrollReveal(topRef)
  const hid = household!.id
  const [allItems, setItems] = useState<Item[]>([])
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  useBack(editing !== null, () => setEditing(null))
  const [quick, setQuick] = useState<string | null>(null)
  const [hint, setHint] = useState('')
  const [undo, setUndo] = useState<Removed | null>(null)
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [shops, setShops] = useState<Shop[]>([])
  const [shopId, setShopId] = useState(() => localStorage.getItem(`mhp-shop-${hid}`) ?? DEFAULT_SHOP.id)
  const [mode, setMode] = useState<SortMode>(() => (localStorage.getItem('mhp-sort') === 'category' ? 'category' : 'route'))
  const [shopMenu, setShopMenu] = useState(false)
  // Mehrere Listen (Supermarkt, Drogerie, Baumarkt …): gewählte Liste pro Gerät
  const lists = useMemo(() => [MAIN_LIST, ...(household?.shoppingLists ?? [])], [household?.shoppingLists])
  const [listChoice, setListChoice] = useState(() => localStorage.getItem(`mhp-list-${hid}`) ?? MAIN_LIST.id)
  const list = lists.find((l) => l.id === listChoice) ?? MAIN_LIST
  const isMain = list.id === MAIN_LIST.id
  const chooseList = (id: string) => {
    setListChoice(id)
    setEditing(null)
    setQuick(null)
    localStorage.setItem(`mhp-list-${hid}`, id)
  }
  useDeepLink('einkauf', chooseList)
  const items = useMemo(() => allItems.filter((i) => (i.list ?? MAIN_LIST.id) === list.id), [allItems, list.id])
  const openCounts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const i of allItems) if (!i.checked) c[i.list ?? MAIN_LIST.id] = (c[i.list ?? MAIN_LIST.id] ?? 0) + 1
    return c
  }, [allItems])
  const quickForm = useRef<HTMLFormElement>(null)
  const quickSent = useRef('')

  const itemsCol = collection(db, 'households', hid, 'shoppingItems')
  const historyCol = collection(db, 'households', hid, 'itemHistory')
  const shopsCol = collection(db, 'households', hid, 'shops')

  useEffect(
    () =>
      onSnapshot(collection(db, 'households', hid, 'shoppingItems'), (snap) =>
        setItems(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data(ESTIMATE) }) as Item)
            .sort((a, b) => millis(a.createdAt) - millis(b.createdAt)),
        ),
      ),
    [hid],
  )
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'households', hid, 'itemHistory'), orderBy('count', 'desc'), limit(200)),
        (snap) => setHistory(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as HistoryEntry)),
      ),
    [hid],
  )

  useEffect(
    () =>
      onSnapshot(collection(db, 'households', hid, 'shops'), (snap) =>
        setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Shop)),
      ),
    [hid],
  )

  const shopList = useMemo(() => (shops.length > 0 ? sortShops(shops) : [DEFAULT_SHOP]), [shops])
  const shop = shopList.find((s) => s.id === shopId) ?? shopList[0]

  const open = items.filter((i) => !i.checked)
  const done = items.filter((i) => i.checked)
  // Einkaufstour: Jeder offene Artikel kommt zu dem Laden, in dem er meist gekauft wird
  // (unbekannte zum ersten Laden), Läden in Tour-Reihenfolge, darin nach Laufweg sortiert.
  const tour = useMemo(() => {
    const byShop = new Map(shopList.map((s) => [s.id, [] as { item: Item; value: number }[]]))
    for (const i of open) {
      const key = itemKey(normalize(i.name))
      const home = homeShop(shopList, key) ?? shopList[0]
      byShop.get(home.id)!.push({ item: i, value: routeValue(home, key, i.category) })
    }
    return shopList
      .map((s) => ({ shop: s, rows: byShop.get(s.id)!.sort((a, b) => a.value - b.value) }))
      .filter((g) => g.rows.length > 0)
  }, [open, shopList])
  const groups = useMemo(
    () =>
      CATEGORIES.map((c) => ({ ...c, items: open.filter((i) => categoryOf(i.category).id === c.id) })).filter(
        (g) => g.items.length > 0,
      ),
    [open],
  )
  const suggestions = useMemo(() => {
    const q = normalize(text)
    if (!q) return []
    const onList = new Set(open.map((i) => normalize(i.name)))
    return history.filter((h) => h.id.includes(q) && !onList.has(h.id)).slice(0, 5)
  }, [text, history, open])

  async function add(rawName: string, knownCategory?: CategoryId) {
    // Menge am Anfang abtrennen: "2 l Milch" → Artikel "Milch", Menge "2 l"
    const { name, qty } = splitQuantity(rawName)
    if (!name) return
    const key = normalize(name)
    setText('')
    const existing = items.find((i) => normalize(i.name) === key)
    if (existing && !existing.checked) {
      if (qty) {
        const merged = mergeQuantity(existing.qty, qty)
        setHint(`„${existing.name}“ stand schon auf der Liste, Menge jetzt ${merged}.`)
        await updateDoc(doc(itemsCol, existing.id), { qty: merged })
      } else setHint(`„${existing.name}“ steht schon auf der Liste.`)
      return
    }
    setHint('')
    const category = knownCategory ?? history.find((h) => h.id === key)?.category ?? guessCategory(name)
    noteAdded(hid, name)
    if (existing) {
      await updateDoc(doc(itemsCol, existing.id), { checked: false, qty, need: '', createdAt: serverTimestamp() })
    } else {
      await setDoc(doc(itemsCol), {
        name,
        ...(qty && { qty }),
        ...(!isMain && { list: list.id }),
        category,
        checked: false,
        createdAt: serverTimestamp(),
        createdBy: profile?.displayName ?? user?.email ?? '',
      })
    }
    await setDoc(doc(historyCol, key.replaceAll('/', '∕')), { name, category, count: increment(1) }, { merge: true })
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    add(text)
  }

  function toggle(item: Item) {
    noteChecked(hid, item.name, !item.checked)
    if (!isMain) {
      // Andere Listen: keine Laufweg-Sortierung
    } else if (item.checked) forgetCheck(hid)
    else {
      // Abhak-Reihenfolge lernen, damit die Liste beim nächsten Einkauf im Laufweg steht
      const key = itemKey(normalize(item.name))
      // Position relativ zu den Artikeln, die in diesem Laden anstehen (nicht zur ganzen Tour)
      const here = tour.find((g) => g.shop.id === shop.id)?.rows ?? []
      const openHere = here.length + (here.some((r) => r.item.id === item.id) ? 0 : 1)
      const learned = learnCheck(hid, shop, key, item.category, openHere)
      setDoc(doc(shopsCol, shop.id), { name: shop.name, ...learned, count: { [key]: increment(1) } }, { merge: true })
    }
    return updateDoc(doc(itemsCol, item.id), { checked: !item.checked })
  }

  function showUndo(u: Removed) {
    clearTimeout(undoTimer.current)
    setUndo(u)
    undoTimer.current = setTimeout(() => setUndo(null), 6000)
  }
  useEffect(() => () => clearTimeout(undoTimer.current), [])
  function move(item: Item, dir: -1 | 1) {
    const group = tour.find((g) => g.rows.some((r) => r.item.id === item.id))
    if (!group) return
    const index = group.rows.findIndex((r) => r.item.id === item.id)
    const value = movedValue(
      group.rows.map((r) => r.value),
      index,
      dir,
    )
    if (value === null) return
    const s = group.shop
    return setDoc(doc(shopsCol, s.id), { name: s.name, pos: { [itemKey(normalize(item.name))]: value } }, { merge: true })
  }

  /** Artikel fest einem Laden zuordnen: dort zählt er dann als am häufigsten gekauft. */
  function buyAt(item: Item, target: Shop) {
    setEditing(null)
    const key = itemKey(normalize(item.name))
    const max = Math.max(0, ...shopList.filter((s) => s.id !== target.id).map((s) => s.count?.[key] ?? 0))
    if ((target.count?.[key] ?? 0) > max) return
    return setDoc(doc(shopsCol, target.id), { name: target.name, count: { [key]: max + 1 } }, { merge: true })
  }

  async function reorderShops(ids: string[]) {
    const batch = writeBatch(db)
    ids.forEach((id, order) => {
      const s = shopList.find((x) => x.id === id)
      if (s) batch.set(doc(shopsCol, id), { name: s.name, order }, { merge: true })
    })
    await batch.commit()
  }

  /** Laden in der Einkaufstour eine Stelle nach vorne (-1) oder hinten (+1) schieben. */
  function moveShop(dir: -1 | 1) {
    const ids = shopList.map((s) => s.id)
    const i = ids.indexOf(shop.id)
    const j = i + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    return reorderShops(ids)
  }

  function chooseShop(id: string) {
    if (mode === 'route' && id === shop.id) {
      setShopMenu(!shopMenu)
      return
    }
    setShopMenu(false)
    setShopId(id)
    setMode('route')
    localStorage.setItem(`mhp-shop-${hid}`, id)
    localStorage.setItem('mhp-sort', 'route')
  }

  function chooseCategories() {
    setShopMenu(false)
    setMode('category')
    localStorage.setItem('mhp-sort', 'category')
  }

  async function addShop() {
    const name = prompt('Name des Ladens (z. B. „Rewe Hauptstraße“):')?.trim()
    if (!name) return
    // Der erste Laden übernimmt, was bisher für den Standard-Laden gelernt wurde
    const ref = shops.length === 0 ? doc(shopsCol, DEFAULT_SHOP.id) : doc(shopsCol)
    await setDoc(ref, { name, order: shops.length === 0 ? 0 : Math.max(...shopList.map((s, i) => s.order ?? i)) + 1 }, { merge: true })
    setShopMenu(false)
    setShopId(ref.id)
    setMode('route')
    localStorage.setItem(`mhp-shop-${hid}`, ref.id)
    localStorage.setItem('mhp-sort', 'route')
  }

  async function renameShop() {
    setShopMenu(false)
    const name = prompt('Neuer Name:', shop.name)?.trim()
    if (name) await setDoc(doc(shopsCol, shop.id), { name }, { merge: true })
  }

  async function resetShop() {
    setShopMenu(false)
    if (!confirm(`Gelernte Reihenfolge für „${shop.name}“ vergessen?`)) return
    await setDoc(doc(shopsCol, shop.id), { name: shop.name, order: shop.order ?? null, pos: {}, catPos: {}, count: {} })
  }

  async function deleteShop() {
    setShopMenu(false)
    if (!confirm(`„${shop.name}“ mit der gelernten Reihenfolge löschen?`)) return
    await deleteDoc(doc(shopsCol, shop.id))
  }

  function remove(item: Item) {
    if (!item.checked) noteRemoved(hid, item.name)
    setEditing(null)
    showUndo({ text: `„${item.name}“ entfernt`, items: [item] })
    return deleteDoc(doc(itemsCol, item.id))
  }

  // Gelöschte Artikel mit derselben ID wiederherstellen (Reihenfolge bleibt erhalten)
  async function restore() {
    if (!undo) return
    clearTimeout(undoTimer.current)
    const { items: removed } = undo
    setUndo(null)
    const batch = writeBatch(db)
    for (const { id, ...data } of removed) batch.set(doc(itemsCol, id), { ...data, createdAt: data.createdAt ?? serverTimestamp() })
    await batch.commit()
  }

  async function rename(item: Item, value: string) {
    const { name, qty } = splitQuantity(value)
    if (!name || name === item.name) return
    await updateDoc(doc(itemsCol, item.id), { name, ...(qty && { qty: mergeQuantity(item.qty, qty) }) })
  }

  async function changeQty(item: Item, value: string) {
    const qty = value.trim()
    if (qty === (item.qty ?? '')) return
    await updateDoc(doc(itemsCol, item.id), { qty })
  }

  // Schnellbearbeitung: sofort speichern; Enter oder Tippen daneben schließt sie
  async function saveQuick(item: Item, close: boolean) {
    const f = quickForm.current?.elements
    if (close) setQuick(null)
    if (!f) return
    const qty = (f.namedItem('qty') as HTMLInputElement).value
    const name = (f.namedItem('itemName') as HTMLInputElement).value
    const key = `${qty}|${name}`
    if (key === quickSent.current) return
    quickSent.current = key
    await changeQty(item, qty)
    await rename(item, name)
  }
  const saveQuickRef = useRef(saveQuick)
  const itemsRef = useRef(items)
  useLayoutEffect(() => {
    saveQuickRef.current = saveQuick
    itemsRef.current = items
  })
  useEffect(() => {
    if (!quick) return
    const item = items.find((i) => i.id === quick)
    quickSent.current = item ? `${item.qty ?? ''}|${item.name}` : ''
    const onDown = (e: PointerEvent) => {
      const current = itemsRef.current.find((i) => i.id === quick)
      if (current && !quickForm.current?.contains(e.target as Node)) void saveQuickRef.current(current, true)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick])

  async function changeCategory(item: Item, category: CategoryId) {
    setEditing(null)
    await updateDoc(doc(itemsCol, item.id), { category })
    // Merken, damit der Artikel beim nächsten Mal gleich richtig einsortiert wird
    await setDoc(doc(historyCol, normalize(item.name).replaceAll('/', '∕')), { name: item.name, category }, { merge: true })
  }

  async function clearDone() {
    const batch = writeBatch(db)
    done.forEach((i) => batch.delete(doc(itemsCol, i.id)))
    showUndo({ text: done.length === 1 ? '1 Artikel entfernt' : `${done.length} Artikel entfernt`, items: done })
    await batch.commit()
  }

  const homeShopOf = (item: Item) => homeShop(shopList, itemKey(normalize(item.name))) ?? shopList[0]

  function renderRow(item: Item, showIcon = false) {
    return (
      <SwipeItem key={item.id} className={`item ${item.checked ? 'checked' : ''}`} enabled={!item.checked && quick !== item.id}
        onSwipe={() => toggle(item)}
        onSwipeLeft={() => {
          setEditing(null)
          setQuick(item.id)
        }}
      >
        <button className="check" aria-label={item.checked ? 'Wieder offen' : 'Abhaken'} onClick={() => toggle(item)}>
          {item.checked ? '✓' : ''}
        </button>
        {quick === item.id ? (
          <form
            ref={quickForm}
            className="quick-edit"
            onSubmit={(e) => {
              e.preventDefault()
              void saveQuick(item, true)
            }}
          >
            <input name="qty" defaultValue={item.qty ?? ''} placeholder="Menge" autoComplete="off" onBlur={() => saveQuick(item, false)} />
            <input
              name="itemName"
              defaultValue={item.name}
              placeholder="Artikel"
              autoComplete="off"
              enterKeyHint="done"
              autoFocus
              onBlur={() => saveQuick(item, false)}
            />
          </form>
        ) : (
        <span
          className="name"
          onClick={() => !item.checked && setEditing(editing === item.id ? null : item.id)}
        >
          {showIcon && <span className="cat-icon"><Icon e={categoryOf(item.category).icon} /></span>}
          <span className="label">
            {item.qty && <span className="qty">{item.qty}</span>}
            {item.name}
          </span>
          {item.need && <span className="need">für Rezepte: {item.need}</span>}
        </span>
        )}
        {!item.checked && quick !== item.id && (
          <button className="icon-btn" aria-label="Bearbeiten" onClick={() => setEditing(editing === item.id ? null : item.id)}>
            ⋯
          </button>
        )}
        {item.checked && (
          <button className="icon-btn" aria-label="Löschen" onClick={() => remove(item)}>
            ✕
          </button>
        )}
        {editing === item.id && (
          <div className="item-menu">
            <div className="menu-label">Name und Menge</div>
            <form
              className="qty-row edit-row"
              onSubmit={(e) => {
                e.preventDefault()
                ;(document.activeElement as HTMLElement | null)?.blur()
              }}
            >
              <input
                name="itemName"
                defaultValue={item.name}
                placeholder="Artikel"
                enterKeyHint="next"
                autoComplete="off"
                onBlur={(e) => rename(item, e.target.value)}
              />
              <input
                name="qty"
                defaultValue={item.qty ?? ''}
                placeholder="z. B. 2, 500 g, 1 Pck"
                enterKeyHint="done"
                autoComplete="off"
                onBlur={(e) => changeQty(item, e.target.value)}
              />
            </form>
            {isMain && mode === 'route' && (
              <>
                <div className="menu-label">Position im Laden</div>
                <div className="move-btns">
                  <button onClick={() => move(item, -1)}>▲ Früher</button>
                  <button onClick={() => move(item, 1)}>▼ Später</button>
                </div>
              </>
            )}
            {isMain && mode === 'route' && shopList.length > 1 && (
              <>
                <div className="menu-label">Meist gekauft bei</div>
                <div className="chips">
                  {shopList.map((s) => (
                    <button
                      key={s.id}
                      className={homeShopOf(item)?.id === s.id ? 'chip shop active' : 'chip shop'}
                      onClick={() => buyAt(item, s)}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            {lists.length > 1 && (
              <>
                <div className="menu-label">Liste</div>
                <div className="chips">
                  {lists.map((l) => (
                    <button
                      key={l.id}
                      className={l.id === list.id ? 'chip active' : 'chip'}
                      onClick={() => {
                        setEditing(null)
                        if (l.id !== list.id) void updateDoc(doc(itemsCol, item.id), { list: l.id })
                      }}
                    >
                      <Icon e={l.icon} /> {l.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="menu-label">Kategorie</div>
            <div className="chips">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                className={c.id === item.category ? 'chip active' : 'chip'}
                onClick={() => changeCategory(item, c.id)}
              >
                <Icon e={c.icon} /> {c.label}
              </button>
            ))}
            </div>
            <button className="link small danger-btn" onClick={() => remove(item)}>
              <Icon e="🗑" /> Von der Liste entfernen
            </button>
          </div>
        )}
      </SwipeItem>
    )
  }

  return (
    <div className="stack">
      {/* Die Listen (Supermarkt, Drogerie …) tauchen nur beim Hochscrollen über der Eingabe auf */}
      <div className="shop-top" ref={topRef}>
      <div className={listsShown ? 'list-reveal shown' : 'list-reveal'} aria-hidden={!listsShown} inert={!listsShown}>
        <ListChips hid={hid} lists={lists} activeId={list.id} counts={openCounts} items={allItems} onChoose={chooseList} />
      </div>
      <form className="add-row inline" onSubmit={submit}>
        <input
          placeholder={isMain ? 'Was wird gebraucht? (z. B. 2 l Milch)' : `Was fehlt für ${list.name}?`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          enterKeyHint="done"
          autoComplete="off"
        />
        <button className="primary" disabled={!text.trim()} aria-label="Hinzufügen">
          +
        </button>
      </form>
      </div>
      {suggestions.length > 0 && (
        <div className="chips">
          {suggestions.map((s) => (
            <button key={s.id} className="chip" onClick={() => add(s.name, s.category)}>
              <Icon e={categoryOf(s.category).icon} /> {s.name}
            </button>
          ))}
        </div>
      )}
      {hint && <p className="muted small">{hint}</p>}

      {isMain && (<>
      <div className="segmented compact" role="tablist" aria-label="Sortierung">
        <button className={mode === 'route' ? 'active' : ''} onClick={() => mode !== 'route' && chooseShop(shop.id)}>
          <Icon e="🛒" /> Nach Laufweg
        </button>
        <button className={mode === 'category' ? 'active' : ''} onClick={chooseCategories}>
          <Icon e="🗂" /> Nach Kategorie
        </button>
      </div>
      {mode === 'route' && (
        <div className="shop-bar">
          <span className="menu-label">Ich bin bei:</span>
          <ShopChips shops={shopList} activeId={shop.id} onChoose={chooseShop} onReorder={reorderShops} onAdd={addShop} />
        </div>
      )}
      {shopMenu && mode === 'route' && (
        <div className="chips">
          {shopList.length > 1 && (
            <>
              <button className="chip" onClick={() => moveShop(-1)} disabled={shopList[0].id === shop.id}>
                ◀ Früher in der Tour
              </button>
              <button className="chip" onClick={() => moveShop(1)} disabled={shopList[shopList.length - 1].id === shop.id}>
                Später in der Tour ▶
              </button>
            </>
          )}
          <button className="chip" onClick={renameShop}>
            <Icon e="✏" /> Umbenennen
          </button>
          <button className="chip" onClick={resetShop}>
            <Icon e="🔄" /> Reihenfolge vergessen
          </button>
          {shops.some((s) => s.id === shop.id) && (
            <button className="chip danger" onClick={deleteShop}>
              <Icon e="🗑" /> Laden löschen
            </button>
          )}
        </div>
      )}
      </>)}

      {open.length === 0 && <p className="muted placeholder">Die Liste ist leer. <Icon e="🎉" /></p>}

      {!isMain && open.length > 0 && (
        <ul className="list card">{open.map((i) => renderRow(i, true))}</ul>
      )}

      {isMain && mode === 'route' && open.length > 0 && (
        <ul className="list card">
          {tour.map((g, gi) => [
            tour.length > 1 && (
              <li key={`shop-${g.shop.id}`} className={gi === 0 ? 'shop-divider first' : 'shop-divider'}>
                <Icon e="🛒" /> {g.shop.name}
              </li>
            ),
            ...g.rows.map((r) => renderRow(r.item, true)),
          ])}
        </ul>
      )}

      {isMain && mode === 'category' && groups.map((g) => (
        <section key={g.id}>
          <h3 className="group-title">
            <Icon e={g.icon} /> {g.label}
          </h3>
          <ul className="list card">
            {g.items.map((i) => renderRow(i))}
          </ul>
        </section>
      ))}

      {done.length > 0 && (
        <section>
          <div className="group-head">
            <h3 className="group-title">Im Wagen ({done.length})</h3>
            <button className="link small" onClick={clearDone}>
              Alle entfernen
            </button>
          </div>
          <ul className="list card">
            {done.map((i) => renderRow(i))}
          </ul>
        </section>
      )}
      {undo && (
        <div className="toast">
          <span>{undo.text}</span>
          <button className="link" onClick={restore}>
            Rückgängig
          </button>
        </div>
      )}
    </div>
  )
}
