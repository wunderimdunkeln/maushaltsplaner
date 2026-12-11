// Kategorien in typischer Supermarkt-Reihenfolge
export const CATEGORIES = [
  { id: 'produce', label: 'Obst & Gemüse', icon: '🥦' },
  { id: 'bakery', label: 'Brot & Backwaren', icon: '🥖' },
  { id: 'dairy', label: 'Milchprodukte & Eier', icon: '🧀' },
  { id: 'meat', label: 'Fleisch & Fisch', icon: '🥩' },
  { id: 'frozen', label: 'Tiefkühl', icon: '🧊' },
  { id: 'pantry', label: 'Vorräte & Gewürze', icon: '🥫' },
  { id: 'drinks', label: 'Getränke', icon: '🥤' },
  { id: 'snacks', label: 'Süßes & Snacks', icon: '🍫' },
  { id: 'household', label: 'Drogerie & Haushalt', icon: '🧻' },
  { id: 'other', label: 'Sonstiges', icon: '🛍️' },
] as const

export type CategoryId = (typeof CATEGORIES)[number]['id']

const KEYWORDS: Record<Exclude<CategoryId, 'other'>, string[]> = {
  produce: [
    'apfel', 'äpfel', 'banane', 'birne', 'zitrone', 'limette', 'orange', 'mandarine', 'traube',
    'beere', 'kiwi', 'mango', 'ananas', 'melone', 'avocado', 'tomate', 'gurke', 'paprika',
    'salat', 'rucola', 'spinat', 'karotte', 'möhre', 'kartoffel', 'zwiebel', 'knoblauch',
    'ingwer', 'zucchini', 'aubergine', 'brokkoli', 'blumenkohl', 'kohl', 'lauch', 'porree',
    'pilz', 'champignon', 'sellerie', 'kürbis', 'mais', 'radieschen', 'petersilie',
    'schnittlauch', 'basilikum', 'koriander', 'minze', 'dill', 'obst', 'gemüse', 'frühlingszwiebel',
  ],
  bakery: ['brot', 'brötchen', 'toast', 'baguette', 'croissant', 'brezel', 'laugen', 'semmel', 'wrap', 'tortilla', 'kuchen'],
  dairy: [
    'milch', 'joghurt', 'jogurt', 'quark', 'käse', 'butter', 'sahne', 'schmand', 'creme fraiche',
    'crème fraîche', 'frischkäse', 'mozzarella', 'parmesan', 'feta', 'eier', 'ei ', 'skyr', 'kefir', 'margarine',
  ],
  meat: [
    'fleisch', 'hähnchen', 'huhn', 'pute', 'rind', 'schwein', 'hack', 'wurst', 'schinken', 'salami',
    'speck', 'bacon', 'lachs', 'fisch', 'thunfisch', 'garnele', 'shrimp', 'steak', 'schnitzel', 'tofu',
  ],
  frozen: ['tiefkühl', 'tk ', 'tk-', 'eis', 'pizza', 'pommes', 'erbsen'],
  pantry: [
    'nudel', 'pasta', 'spaghetti', 'penne', 'reis', 'mehl', 'zucker', 'salz', 'pfeffer', 'öl',
    'essig', 'senf', 'ketchup', 'mayo', 'brühe', 'gewürz', 'paprikapulver', 'zimt', 'hefe',
    'backpulver', 'dose', 'konserve', 'passierte', 'tomatenmark', 'bohnen', 'linsen', 'kichererbsen',
    'haferflocken', 'müsli', 'cornflakes', 'honig', 'marmelade', 'nutella', 'erdnussbutter',
    'kaffee', 'tee', 'kakao', 'sojasoße', 'sojasauce', 'curry', 'kokosmilch', 'nüsse', 'mandeln',
  ],
  drinks: ['wasser', 'saft', 'cola', 'limo', 'bier', 'wein', 'sekt', 'schorle', 'sprudel', 'mate', 'smoothie'],
  snacks: ['schokolade', 'chips', 'kekse', 'gummibär', 'bonbon', 'riegel', 'popcorn', 'cracker', 'süßigkeit', 'flips'],
  household: [
    'klopapier', 'toilettenpapier', 'küchenrolle', 'taschentuch', 'spülmittel', 'waschmittel',
    'weichspüler', 'müllbeutel', 'shampoo', 'duschgel', 'seife', 'zahnpasta', 'zahnbürste', 'deo',
    'schwamm', 'reiniger', 'tabs', 'batterie', 'alufolie', 'frischhaltefolie', 'backpapier',
  ],
}

export function guessCategory(name: string): CategoryId {
  const text = ` ${name.toLowerCase()} `
  // Längste passende Stichworte gewinnen (z. B. "paprikapulver" vor "paprika")
  let best: { id: CategoryId; len: number } = { id: 'other', len: 0 }
  for (const [id, words] of Object.entries(KEYWORDS)) {
    for (const w of words) {
      if (w.length > best.len && text.includes(w)) best = { id: id as CategoryId, len: w.length }
    }
  }
  return best.id
}

export const categoryOf = (id: string) =>
  CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1]

export const normalize = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')
