export type Recipe = {
  id: string
  title: string
  imageUrl: string
  description: string
  ingredients: string[]
  steps: string[]
  servings: string
  totalTime: string
  categories: string[]
  sourceUrl: string
  notes: string
  /** Lieblingsrezept (für den ganzen Haushalt) */
  favorite?: boolean
  /** Zuletzt gekocht (JJJJ-MM-TT) und wie oft insgesamt */
  lastCooked?: string
  cookCount?: number
}

export type RecipeDraft = Omit<Recipe, 'id'>

export const emptyDraft = (): RecipeDraft => ({
  title: '',
  imageUrl: '',
  description: '',
  ingredients: [],
  steps: [],
  servings: '',
  totalTime: '',
  categories: [],
  sourceUrl: '',
  notes: '',
})

export const DEFAULT_CATEGORIES = [
  'Frühstück', 'Hauptgericht', 'Beilage', 'Salat', 'Suppe', 'Dessert', 'Backen',
  'Snack', 'Getränk', 'Vegetarisch', 'Vegan', 'Schnell',
]
