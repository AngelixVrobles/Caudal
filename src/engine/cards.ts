// Credit cards: what each statement asks for, by when, and what it costs not to pay it.
// The rules are the ones the Superintendencia de Bancos sets for cards in the Dominican Republic (Instructivo, Circular SB 005/13).
import type { Account, Tx } from '../data/types'
import { addDays, daysInMonth, diffDays, toISO, type ISODate } from '../lib/dates'
import { between, counts, received, toBase, type Ctx } from './finance'

/** A payment a card asks for. */
export interface CardDue {
  accountId: string
  name: string
  date: ISODate
  /** In the base currency, and in the card's own. */
  amount: number
  own: number
  currency: string
}

/**
 * setup: no payment day yet. clear: the last statement asks for nothing. paid: it is covered.
 * open / soon / today: still to pay, with time, within SOON days, or on its last day.
 * late: its last day went by without the minimum. financed: the minimum is covered, the rest pays interest.
 */
export type CardStatus = 'setup' | 'clear' | 'paid' | 'open' | 'soon' | 'today' | 'late' | 'financed'

export interface CardMove {
  tx: Tx
  date: ISODate
  /** In the card's currency: positive lowers the debt (a payment, a refund), negative raises it. */
  delta: number
}

/** Where a card stands. Money in the card's own currency, always positive. */
export interface CardState {
  account: Account
  currency: string
  /** Everything owed today. */
  debt: number
  /** Paid too much: the card owes you. */
  favor: number
  limit: number | null
  apr: number | null
  /** Its days of the month: when statements close and the last one to pay. */
  cutDay: number | null
  dueDay: number | null
  /** The last statement that closed, and the next one to close. Null until the card has its cut day. */
  cut: ISODate | null
  nextCut: ISODate | null
  /** The last day to pay the last statement, and the next one. Null until the card has its payment day. */
  due: ISODate | null
  nextDue: ISODate | null
  /** What the last statement asked for in all, and how much of it is interest, commissions and charges. */
  statement: number
  fees: number
  /** What the movements alone add up to at that cut. It differs from `statement` when the bank says something else. */
  counted: number
  /** The statement's figures are the ones the bank gave. */
  bank: boolean
  /** Paid (or refunded) since it closed. */
  paid: number
  /** Still to pay of it. */
  left: number
  /** The minimum it asked for, what is missing of it, and where the figure comes from. */
  min: number
  minLeft: number
  minFrom: 'bank' | 'card' | 'estimate'
  /** Bought since it closed: what the next statement brings so far. */
  fresh: number
  /** Instalments that no statement asks for yet. */
  later: number
  status: CardStatus
  /** Every movement of the card, the newest first. */
  moves: CardMove[]
}

/** Days before the last day to pay from which a card asks for attention. */
export const SOON = 5
/** What cards here charge a year, for estimates on a card without its rate (the average was 58 % in 2026). */
export const TYPICAL_APR = 60
/** The minimum returns the capital in 36 payments, plus all the interest and charges. */
const MIN_PARTS = 36

// --- Days of the month ---------------------------------------------------------------------------

/** Day `day` of a month, or its last one when the month is shorter. */
const dayIn = (y: number, m0: number, day: number) => toISO(new Date(y, m0, Math.min(day, daysInMonth(y, m0)), 12))
const ym = (s: ISODate) => s.split('-').map(Number) as [number, number, number]

/** The next time `day` comes round, `from` included. */
export function nextDay(from: ISODate, day: number): ISODate {
  const [y, m] = ym(from)
  const d = dayIn(y, m - 1, day)
  return d >= from ? d : dayIn(y, m, day)
}
/** The last time `day` came round before `from`. */
export function prevDay(from: ISODate, day: number): ISODate {
  const [y, m] = ym(from)
  const d = dayIn(y, m - 1, day)
  return d < from ? d : dayIn(y, m - 2, day)
}
/** The last day to pay a statement: the first payment day after it closes. */
export const dueAfter = (cut: ISODate, dueDay: number) => nextDay(addDays(cut, 1), dueDay)

/** How many statements closed from `from` to `to`, both included. */
function cutsIn(from: ISODate, to: ISODate, cutDay: number): number {
  const a = nextDay(from, cutDay)
  if (a > to) return 0
  const [y1, m1] = ym(a)
  const [y2, m2] = ym(prevDay(addDays(to, 1), cutDay))
  return (y2 - y1) * 12 + (m2 - m1) + 1
}

// --- One card ----------------------------------------------------------------------------------------

/** The account that holds the card's days, name and digits: itself, or the main one for its other currency. */
export const mainOf = (ctx: Ctx, a: Account): Account => {
  const m = a.cardOf ? ctx.acc.get(a.cardOf) : undefined
  return m && !m.archived ? m : a
}

function movesOf(ctx: Ctx, a: Account): CardMove[] {
  const out: CardMove[] = []
  for (const tx of ctx.data.txs) {
    if (tx.accountId === a.id && counts(a, tx)) out.push({ tx, date: tx.date, delta: tx.type === 'expense' || tx.type === 'transfer' ? -tx.amount : tx.amount })
    if (tx.type === 'transfer' && tx.toAccountId === a.id && counts(a, tx)) out.push({ tx, date: tx.date, delta: received(ctx, tx) })
  }
  return out
}

/** Of a purchase in instalments, what no statement up to `cut` has asked for. */
function unbilled(t: Tx, cut: ISODate, cutDay: number): number {
  const n = t.months ?? 1
  const k = Math.min(n, cutsIn(t.date, cut, cutDay))
  return t.amount - Math.round((t.amount * k) / n)
}

const isPlan = (m: CardMove) => m.tx.type === 'expense' && (m.tx.months ?? 1) > 1
/** Interest, commissions and charges, as opposed to what was bought. */
const feeOf = (t: Tx) =>
  t.type !== 'expense' ? 0 : t.splits?.length ? t.splits.reduce((s, x) => (x.categoryId === 'comisiones' ? s + x.amount : s), 0) : t.categoryId === 'comisiones' ? t.amount : 0

/** What a statement asked for, from the movements alone. */
function statementAt(a: Account, moves: CardMove[], cut: ISODate, cutDay: number): { balance: number; fees: number } {
  const from = prevDay(cut, cutDay)
  let owed = -a.opening
  let fees = 0
  for (const m of moves) {
    if (m.date > cut) continue
    owed -= m.delta
    if (isPlan(m)) owed -= unbilled(m.tx, cut, cutDay)
    if (m.date > from) fees += feeOf(m.tx)
  }
  const balance = Math.max(0, owed)
  return { balance, fees: Math.min(balance, fees) }
}

const creditsIn = (moves: CardMove[], after: ISODate, until: ISODate = '9999-12-31') => moves.reduce((s, m) => (m.delta > 0 && m.date > after && m.date <= until ? s + m.delta : s), 0)

/**
 * Interest for not paying a statement in full: its capital still unpaid at the close of each day, averaged over the days
 * to the next cut, by a twelfth of the yearly rate. Payments cover interest and charges first. Nothing when all of it
 * was paid by its last day.
 */
function interestOn(balance: number, fees: number, cut: ISODate, nextCut: ISODate, due: ISODate | null, apr: number, pays: { date: ISODate; amount: number }[]): number {
  const by = (d: ISODate) => pays.reduce((s, p) => (p.date > cut && p.date <= d ? s + p.amount : s), 0)
  if (balance <= 0 || by(due ?? nextCut) >= balance) return 0
  const days = diffDays(nextCut, cut)
  let sum = 0
  for (let i = 1; i <= days; i++) sum += Math.max(0, balance - fees - Math.max(0, by(addDays(cut, i)) - fees))
  return Math.round(((sum / days) * apr) / 100 / 12)
}

const wholeUp = (cents: number) => Math.ceil(cents / 100) * 100
const minEstimate = (balance: number, fees: number, interest: number) => Math.min(balance, wholeUp((balance - fees) / MIN_PARTS + fees + interest))

/** The least a card asks for each month while a balance is left unpaid: a part of it plus the month's interest. */
export const monthlyMin = (balance: number, apr: number) => minEstimate(balance, 0, Math.round((balance * apr) / 100 / 12))
/** Whether what is owed runs interest, or will: a card paid in full every month never does. */
export const carriesDebt = (c: CardState) => c.debt > 0 && (c.status === 'setup' || c.status === 'late' || c.status === 'financed' || (!!c.account.pays && c.account.pays !== 'full'))

const validDay = (d: unknown): number | null => (typeof d === 'number' && d >= 1 && d <= 31 ? Math.round(d) : null)

export function cardState(ctx: Ctx, a: Account, balance: number): CardState {
  const { today } = ctx
  const m = mainOf(ctx, a)
  const cutDay = validDay(m.cutDay)
  const dueDay = validDay(m.dueDay)
  const moves = movesOf(ctx, a)
  const debt = Math.max(0, -balance)
  const apr = a.apr ?? m.apr ?? null
  const base = { account: a, currency: a.currency, debt, favor: Math.max(0, balance), limit: a.creditLimit || null, apr, cutDay, dueDay, moves }

  if (!cutDay) {
    // Without its cut day, everything owed is due the next time its payment day comes round.
    const min = a.minPayment ? Math.min(debt, a.minPayment) : minEstimate(debt, 0, 0)
    const due = dueDay ? nextDay(today, dueDay) : null
    return {
      ...base,
      cut: null,
      nextCut: null,
      due,
      nextDue: null,
      statement: debt,
      fees: 0,
      counted: debt,
      bank: false,
      paid: 0,
      left: debt,
      min,
      minLeft: min,
      minFrom: a.minPayment ? 'card' : 'estimate',
      fresh: 0,
      later: 0,
      status: !due ? 'setup' : debt <= 0 ? 'clear' : toPay(due, today),
    }
  }

  const cut = prevDay(today, cutDay)
  const nextCut = nextDay(today, cutDay)
  const due = dueDay ? dueAfter(cut, dueDay) : null
  const nextDue = dueDay ? dueAfter(nextCut, dueDay) : null
  const own = statementAt(a, moves, cut, cutDay)
  const said = a.stmt && a.stmt.cut === cut && Number.isFinite(a.stmt.balance) ? a.stmt : null
  const statement = said ? Math.max(0, said.balance) : own.balance
  const fees = Math.min(statement, own.fees)
  const paid = creditsIn(moves, cut)
  const left = Math.min(debt, Math.max(0, statement - paid))
  const later = moves.reduce((s, x) => (isPlan(x) ? s + unbilled(x.tx, nextCut, cutDay) : s), 0)
  const fresh = Math.max(0, debt - left - later)

  let min: number
  let minFrom: CardState['minFrom']
  if (said?.min !== undefined) {
    min = Math.min(statement, said.min)
    minFrom = 'bank'
  } else if (a.minPayment) {
    min = Math.min(statement, a.minPayment)
    minFrom = 'card'
  } else {
    // The minimum carries the interest of the statement before. When its story is not here, count some: asking for a
    // little more than the bank never hurts, asking for less does.
    const before = prevDay(cut, cutDay)
    const known = a.openingDate <= before
    const prev = known ? statementAt(a, moves, before, cutDay) : { balance: statement, fees: 0 }
    const credits = known ? moves.filter((x) => x.delta > 0).map((x) => ({ date: x.date, amount: x.delta })) : []
    const interest = fees > 0 ? 0 : interestOn(prev.balance, prev.fees, before, cut, dueDay ? dueAfter(before, dueDay) : null, apr ?? TYPICAL_APR, credits)
    min = minEstimate(statement, fees, interest)
    minFrom = 'estimate'
  }
  const minLeft = Math.min(left, Math.max(0, min - paid))
  const status: CardStatus =
    statement <= 0 ? (due ? 'clear' : 'setup') : left <= 0 ? 'paid' : !due ? 'setup' : due >= today ? toPay(due, today) : minLeft > 0 ? 'late' : 'financed'
  return { ...base, cut, nextCut, due, nextDue, statement, fees, counted: own.balance, bank: !!said, paid, left, min, minLeft, minFrom, fresh, later, status }
}

function toPay(due: ISODate, today: ISODate): CardStatus {
  const d = diffDays(due, today)
  return d === 0 ? 'today' : d <= SOON ? 'soon' : 'open'
}

const URGENCY: Record<CardStatus, number> = { late: 0, today: 1, soon: 2, financed: 3, open: 4, setup: 5, paid: 6, clear: 7 }

/** Every card in use, the most urgent first. */
export function cardStates(ctx: Ctx, bal: Map<string, number>): CardState[] {
  return ctx.data.accounts
    .filter((a) => a.type === 'credit' && !a.archived)
    .map((a) => cardState(ctx, a, bal.get(a.id) ?? 0))
    .sort((x, y) => URGENCY[x.status] - URGENCY[y.status] || (x.due ?? '9').localeCompare(y.due ?? '9') || x.account.order - y.account.order)
}

// --- What they plan to pay, and when -------------------------------------------------------------------

/** What they mean to pay of a statement: all of it, the minimum, or their own amount. */
function planned(a: Account, balance: number, min: number): number {
  if (a.pays === 'min') return Math.min(balance, min)
  if (a.pays === 'fixed' && a.payAmount) return Math.min(balance, Math.max(min, a.payAmount))
  return balance
}

/** What they still mean to pay of the last statement by its last day. */
export function plannedNow(c: CardState): number {
  if (c.status === 'financed' || c.status === 'paid' || c.status === 'clear') return 0
  return Math.min(c.left, Math.max(c.minLeft, planned(c.account, c.statement, c.min) - c.paid, 0))
}

/** The next statement with what is bought and unpaid so far, and what they mean to pay of it. */
export function nextStatement(c: CardState): { balance: number; plan: number } {
  const carried = c.left - plannedNow(c)
  const balance = c.fresh + carried
  const interest = carried > 0 ? Math.round((carried * (c.apr ?? TYPICAL_APR)) / 100 / 12) : 0
  return { balance, plan: planned(c.account, balance, c.account.minPayment ? Math.min(balance, c.account.minPayment) : minEstimate(balance, 0, interest)) }
}

/** The card payments to come: the last statement by its day (at once when it went by) and the next one by its own. */
export function cardDues(ctx: Ctx, cards: CardState[]): CardDue[] {
  const out: CardDue[] = []
  const add = (c: CardState, date: ISODate, amount: number) => {
    if (amount > 0) out.push({ accountId: c.account.id, name: c.account.name, date, amount: toBase(ctx, amount, c.currency), own: amount, currency: c.currency })
  }
  for (const c of cards) {
    if (c.due) add(c, c.due > ctx.today ? c.due : ctx.today, plannedNow(c))
    if (c.nextDue) add(c, c.nextDue, nextStatement(c).plan)
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

// --- What it costs ---------------------------------------------------------------------------------------

/** The interest the next statement would bring if they pay `pay` more on `date` and nothing after that. */
export function interestAhead(c: CardState, pay = 0, date: ISODate = c.due ?? ''): number {
  if (!c.cut || !c.nextCut || !c.apr) return 0
  const pays = c.moves.filter((m) => m.delta > 0).map((m) => ({ date: m.date, amount: m.delta }))
  if (pay > 0) pays.push({ date: date > c.cut ? date : addDays(c.cut, 1), amount: pay })
  return interestOn(c.statement, c.fees, c.cut, c.nextCut, c.due, c.apr, pays)
}

/** A balance paid in equal parts, one a month and with no new purchases: how much each one is, and the interest in all. */
export function payIn(balance: number, apr: number, months: number): { monthly: number; interest: number } {
  const r = apr / 100 / 12
  const monthly = r > 0 ? Math.ceil((balance * r) / (1 - (1 + r) ** -months)) : Math.ceil(balance / months)
  return { monthly, interest: Math.max(0, monthly * months - balance) }
}

/** Days until something bought today has to be paid. */
export const freeDays = (c: CardState, today: ISODate) => (c.nextDue ? diffDays(c.nextDue, today) : null)

// --- Instalments -------------------------------------------------------------------------------------------

export interface Instalment {
  tx: Tx
  /** Parts already in a statement, and how many there are. */
  done: number
  months: number
  part: number
  /** What no statement has asked for yet. */
  left: number
}

/** The purchases still being paid in parts, the one that ends first on top. */
export function instalments(c: CardState): Instalment[] {
  const { cut, cutDay } = c
  if (!cut || !cutDay) return []
  const out: Instalment[] = []
  for (const m of c.moves) {
    if (!isPlan(m)) continue
    const months = m.tx.months!
    const left = unbilled(m.tx, cut, cutDay)
    if (left > 0) out.push({ tx: m.tx, done: Math.min(months, cutsIn(m.tx.date, cut, cutDay)), months, part: Math.round(m.tx.amount / months), left })
  }
  return out.sort((a, b) => a.months - a.done - (b.months - b.done))
}

// --- Both currencies of one card, and all of them together ------------------------------------------------------

export interface CardGroup {
  id: string
  main: CardState
  /** Its balances: the main one and, on a dual card, the one in the other currency. */
  sides: CardState[]
  /** The balance that asks for attention first. */
  first: CardState
  /** In the main account's currency. Without a limit of its own, the other currency shares the main one's. */
  limit: number | null
  used: number
  free: number | null
}

/** The cards as the bank gives them, in the order of `cards` (the most urgent first). */
export function cardGroups(ctx: Ctx, cards: CardState[]): CardGroup[] {
  const byId = new Map(cards.map((c) => [c.account.id, c]))
  const at = new Map<string, CardGroup>()
  for (const c of cards) {
    const main = byId.get(c.account.cardOf ?? '') ?? c
    const g = at.get(main.account.id) ?? { id: main.account.id, main, sides: [main], first: c, limit: null, used: 0, free: null }
    if (c !== main) g.sides.push(c)
    at.set(g.id, g)
  }
  for (const g of at.values()) {
    const inMain = (cents: number, c: CardState) => between(ctx, cents, c.currency, g.main.currency)
    g.used = g.sides.reduce((sum, c) => sum + inMain(c.debt, c), 0)
    g.limit = g.main.limit === null ? null : g.sides.reduce((sum, c) => sum + inMain(c.limit ?? 0, c), 0)
    g.free = g.limit === null ? null : g.limit - g.used
  }
  return [...at.values()]
}

export interface CardTotals {
  /** Base-currency cents. */
  debt: number
  left: number
  free: number | null
  usage: number | null
  /** The first day one of them has to be paid. */
  due: ISODate | null
}

export function cardTotals(ctx: Ctx, cards: CardState[]): CardTotals {
  let debt = 0
  let left = 0
  let limit = 0
  let used = 0
  let due: ISODate | null = null
  for (const c of cards) {
    debt += toBase(ctx, c.debt, c.currency)
    if (c.status !== 'setup') left += toBase(ctx, c.left, c.currency)
    if (c.limit) limit += toBase(ctx, c.limit, c.currency)
    if (c.limit || c.account.cardOf) used += toBase(ctx, c.debt, c.currency)
    if (c.due && plannedNow(c) > 0 && (!due || c.due < due)) due = c.due
  }
  return { debt, left, free: limit ? limit - used : null, usage: limit ? used / limit : null, due }
}

/** Balance of the last statements, the oldest first, from the day the card was added. */
export function pastStatements(c: CardState, n = 6): { cut: ISODate; balance: number }[] {
  const out: { cut: ISODate; balance: number }[] = []
  const { cutDay } = c
  let cut = c.cut
  for (let i = 0; cut && cutDay && i < n && cut >= c.account.openingDate; i++) {
    out.unshift({ cut, balance: i === 0 ? c.statement : statementAt(c.account, c.moves, cut, cutDay).balance })
    cut = prevDay(cut, cutDay)
  }
  return out
}

/** Cards that share how full they are: under 30 % is healthy, over 50 % weighs on the credit score. */
export const usageTone = (r: number): 'pos' | 'warn' | 'neg' => (r > 0.5 ? 'neg' : r > 0.3 ? 'warn' : 'pos')
