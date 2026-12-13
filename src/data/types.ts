import type { ISODate } from '../lib/dates'

export type AccountType = 'cash' | 'checking' | 'savings' | 'credit' | 'investment' | 'loan' | 'wallet'
export type ColorKey = 'blue' | 'teal' | 'sky' | 'green' | 'yellow' | 'orange' | 'pink' | 'red' | 'brown' | 'gray'

export interface Account {
  id: string
  name: string
  type: AccountType
  currency: string
  /** Signed balance on openingDate, in cents. Debts (credit, loan) are negative. */
  opening: number
  openingDate: ISODate
  color: ColorKey
  icon: string
  liquid: boolean
  creditLimit?: number
  apr?: number
  minPayment?: number
  dueDay?: number
  archived?: boolean
  order: number
  createdAt: number
}

export type CategoryKind = 'expense' | 'income'
export type Group = 'needs' | 'wants' | 'savings' | 'income'
export type Flex = 'fixed' | 'flexible' | 'nonmonthly'

export interface Category {
  id: string
  name: string
  kind: CategoryKind
  group: Group
  flex: Flex
  icon: string
  color: ColorKey
  archived?: boolean
  order: number
}

export type TxType = 'expense' | 'income' | 'transfer' | 'adjust'
export type TxSource = 'manual' | 'quick' | 'voice' | 'receipt' | 'paste' | 'csv' | 'recurring' | 'ai' | 'demo'

export interface Split {
  categoryId: string
  amount: number
  note?: string
}

export interface Tx {
  id: string
  date: ISODate
  /** Positive cents in the account's currency; signed only for 'adjust'. */
  amount: number
  type: TxType
  accountId: string
  toAccountId?: string
  /** Amount received in the destination account's currency (transfers across currencies). */
  toAmount?: number
  categoryId?: string
  payee: string
  note?: string
  tags?: string[]
  splits?: Split[]
  recurringId?: string
  source: TxSource
  createdAt: number
}

export interface Budget {
  categoryId: string
  /** Monthly amount in base-currency cents. */
  amount: number
  /** Per-period overrides keyed by period key (YYYY-MM). */
  overrides?: Record<string, number>
  rollover?: boolean
}

export type GoalKind = 'emergency' | 'purchase' | 'travel' | 'home' | 'education' | 'custom'

export interface Contribution {
  id: string
  date: ISODate
  amount: number
  note?: string
}

export interface Goal {
  id: string
  name: string
  kind: GoalKind
  target: number
  targetDate?: ISODate
  monthly?: number
  icon: string
  color: ColorKey
  contributions: Contribution[]
  accountId?: string
  archived?: boolean
  order: number
  createdAt: number
}

export type Freq = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'yearly'

export interface PricePoint {
  date: ISODate
  amount: number
}

export interface Recurring {
  id: string
  name: string
  type: 'expense' | 'income'
  amount: number
  accountId?: string
  categoryId?: string
  freq: Freq
  nextDate: ISODate
  subscription: boolean
  trialEnds?: ISODate
  history: PricePoint[]
  active: boolean
  remindDays: number
  createdAt: number
}

export interface Rule {
  id: string
  /** Normalized keyword matched against the payee. */
  match: string
  categoryId: string
  rename?: string
  createdAt: number
}

export type BudgetMethod = 'categories' | 'zero' | '503020' | 'flex'
export type Theme = 'dark' | 'light' | 'system'

export interface Settings {
  v: 1
  name?: string
  baseCurrency: string
  locale: string
  secondaryCurrency?: string
  /** Base-currency units per 1 unit of each other currency. */
  rates: Record<string, number>
  method: BudgetMethod
  startDay: number
  theme: Theme
  onboarded: boolean
  demo?: boolean
  /** Expected monthly income (cents) when no recurring income is set. */
  income?: number
  /** Money kept aside that "Disponible hoy" never counts. */
  buffer: number
  /** Flexible bucket for the flex method. */
  flexBudget?: number
  split: { needs: number; wants: number; savings: number }
  ai: boolean
  dismissed?: Record<string, number>
  createdAt: number
}

export interface AppData {
  settings: Settings | null
  accounts: Account[]
  categories: Category[]
  budgets: Record<string, Budget>
  goals: Goal[]
  recurring: Recurring[]
  rules: Rule[]
  /** Newest first. */
  txs: Tx[]
}

export const LIST_DOCS = ['accounts', 'categories', 'budgets', 'goals', 'recurring', 'rules'] as const
export type ListDoc = (typeof LIST_DOCS)[number]
