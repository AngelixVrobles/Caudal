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
  /** Loan: its monthly payment. Card: the minimum it usually asks for, when its statement's own is not known. */
  minPayment?: number
  /** Card or loan: the last day of the month to pay. */
  dueDay?: number
  /** Card: the day of the month its statement closes («fecha de corte»). */
  cutDay?: number
  /** Card: its last four digits, to tell it apart. Never the whole number. */
  last4?: string
  /** Card: the last statement, as the bank says. It wins over what the movements add up to. */
  stmt?: CardStatement
  /** Card: how they pay it every month, so the app sets that much aside. All of it when missing. */
  pays?: 'full' | 'min' | 'fixed'
  /** Card, with `pays: 'fixed'`: how much. */
  payAmount?: number
  /** The other currency of a dual card (pesos and dollars on one plastic): the id of its main account. */
  cardOf?: string
  archived?: boolean
  order: number
  createdAt: number
}

/** A closed statement of a card, in the card's currency. */
export interface CardStatement {
  /** The day it closed. */
  cut: ISODate
  /** What it says you owe («balance al corte»). */
  balance: number
  /** The minimum it asks for. */
  min?: number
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
  /** The business this category belongs to: its money counts there, not in the personal budget. */
  businessId?: string
}

/** A business or side income (a farm, a shop, freelance work): its categories add up to its profit. */
export interface Business {
  id: string
  name: string
  icon: string
  color: ColorKey
  archived?: boolean
  order: number
  createdAt: number
}

/** A payment toward money someone owes you. */
export interface OwedPayment {
  id: string
  date: ISODate
  /** Base-currency cents. */
  amount: number
  accountId: string
  /** The movement it made in that account. */
  txId?: string
  /** When it was written or last changed (ms), to choose between two devices' copies of it. */
  at?: number
}

/**
 * Money someone owes you. A loan took money out of one of your accounts (a balance change, not spending);
 * a sale or service on credit brings income into its category the day they pay.
 */
export interface Receivable {
  id: string
  /** Who owes it. */
  person: string
  /** What for: "Préstamo", "20 pollos", "Mensualidad de diciembre". */
  concept: string
  kind: 'loan' | 'sale'
  /** What they owe in all, in base-currency cents. */
  amount: number
  date: ISODate
  /** When they said they would pay. */
  due?: ISODate
  /** Sale: the income category the payments go to. */
  categoryId?: string
  /** Loan: the account the money left and the movement that took it out. */
  accountId?: string
  txId?: string
  payments: OwedPayment[]
  /** Payments deleted, by id, so a copy from another device that still has one does not bring it back. */
  dropped?: string[]
  note?: string
  /** Settled, or written off: when, and what was left unpaid. */
  closedAt?: ISODate
  forgiven?: number
  /** One month of a client's fee: the client it belongs to. */
  clientId?: string
  /** A fee agreed in another currency, as agreed. */
  fee?: { cents: number; currency: string }
  /** Worked out from the client, not written down yet: only in memory, never saved. */
  virtual?: true
  createdAt: number
}

/** How often a client pays: always whole months. */
export type FeeFreq = 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'yearly'

/** Someone who pays you a fee every so often (a website's hosting and upkeep, a class). Each one due becomes a debt of theirs. */
export interface Client {
  id: string
  name: string
  /** What the fee is for: "Página web". */
  concept: string
  /** The fee, in cents of `currency`. */
  amount: number
  /** When it is not your main one. */
  currency?: string
  freq: FeeFreq
  /** The day of the month it is charged, 1 to 31: in a shorter month, its last day. */
  day: number
  /** The first charge of the terms above. The ones before it were written down with the terms they had. */
  since: ISODate
  /** Days they have to pay after the charge. */
  graceDays?: number
  /** For the reminder, as typed. */
  phone?: string
  /** The income category their payments go to. */
  categoryId?: string
  /** Not while it is paused: no new charges. */
  active: boolean
  note?: string
  createdAt: number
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
  /** A purchase on a card paid in equal parts, one with each statement: how many parts («cuotas»). */
  months?: number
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
  /** The transfer that moved it between accounts. */
  txId?: string
  /** When it was last written down, to tell two copies of it apart. */
  at?: number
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
  /** Contributions deleted by hand, so that they do not come back from another device. */
  dropped?: string[]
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
  /** Where clients can pay you, in your own words: it goes in the reminders. */
  payInfo?: string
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
  businesses: Business[]
  /** By name. */
  clients: Client[]
  /** What people owe you, clients' fees up to today among them. */
  receivables: Receivable[]
  /** Newest first. */
  txs: Tx[]
}

export const LIST_DOCS = ['accounts', 'categories', 'budgets', 'goals', 'recurring', 'rules', 'businesses', 'clients', 'receivables'] as const
export type ListDoc = (typeof LIST_DOCS)[number]
