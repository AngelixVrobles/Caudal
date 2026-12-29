import type { Account, AppData, Budget, Business, Category, Goal, Group, Recurring, Settings, Tx } from '../data/types'
import { convert } from '../lib/money'
import { addDays, diffDays, periodFor, shiftPeriod, toISO, type ISODate, type Period } from '../lib/dates'
import { isDebtType } from '../data/defaults'
import { cardDues, cardStates, type CardDue, type CardState } from './cards'
import { owedAt, owedLinks, type OwedLink } from './owed'
import { occurrences } from './recurring'

export interface Ctx {
  data: AppData
  s: Settings
  today: ISODate
  acc: Map<string, Account>
  cat: Map<string, Category>
  biz: Map<string, Business>
  /** Movements that belong to something someone owes you, by id. */
  owed: Map<string, OwedLink>
  period: Period
}

export function makeCtx(data: AppData, s: Settings, today: ISODate): Ctx {
  return {
    data,
    s,
    today,
    acc: new Map(data.accounts.map((a) => [a.id, a])),
    cat: new Map(data.categories.map((c) => [c.id, c])),
    biz: new Map(data.businesses.map((b) => [b.id, b])),
    owed: owedLinks(data.receivables),
    period: periodFor(today, s.startDay),
  }
}

export const toBase = (ctx: Ctx, cents: number, currency: string) => convert(cents, currency, ctx.s.baseCurrency, ctx.s.rates)
const accCurrency = (ctx: Ctx, id: string | undefined) => (id && ctx.acc.get(id)?.currency) || ctx.s.baseCurrency
/** Cents of one currency in another, through the base one. */
export function between(ctx: Ctx, cents: number, from: string, to: string): number {
  if (from === to) return cents
  const base = toBase(ctx, cents, from)
  const r = ctx.s.rates[to]
  return to === ctx.s.baseCurrency || !r || !Number.isFinite(r) ? base : Math.round(base / r)
}
export const txBase = (ctx: Ctx, t: Tx) => toBase(ctx, t.amount, accCurrency(ctx, t.accountId))
/** The currency of a scheduled payment: its account's. */
export const recurringCurrency = (ctx: Ctx, r: Recurring) => accCurrency(ctx, r.accountId)
/** What a scheduled payment is worth in the base currency. */
export const recurringBase = (ctx: Ctx, r: Recurring, amount = r.amount) => toBase(ctx, amount, accCurrency(ctx, r.accountId))
/** What a transfer adds to the account it goes to, in that account's currency. */
export const received = (ctx: Ctx, t: Tx) => t.toAmount ?? between(ctx, t.amount, accCurrency(ctx, t.accountId), accCurrency(ctx, t.toAccountId))

/** A transaction moves an account's balance only from the account's opening point on. */
export function counts(a: Account | undefined, t: Tx): a is Account {
  if (!a) return false
  if (t.date < a.openingDate) return false
  if (t.date === a.openingDate && t.createdAt && a.createdAt && t.createdAt < a.createdAt) return false
  return true
}

/** Balances per account, in each account's own currency, at the end of `upTo`. */
export function balances(ctx: Ctx, upTo: ISODate = '9999-12-31'): Map<string, number> {
  const out = new Map<string, number>()
  for (const a of ctx.data.accounts) out.set(a.id, a.opening)
  for (const t of ctx.data.txs) {
    if (t.date > upTo) continue
    const a = ctx.acc.get(t.accountId)
    if (counts(a, t)) {
      const v = out.get(t.accountId) ?? 0
      if (t.type === 'expense' || t.type === 'transfer') out.set(t.accountId, v - t.amount)
      else out.set(t.accountId, v + t.amount)
    }
    if (t.type === 'transfer' && t.toAccountId) {
      if (counts(ctx.acc.get(t.toAccountId), t)) out.set(t.toAccountId, (out.get(t.toAccountId) ?? 0) + received(ctx, t))
    }
  }
  return out
}

export interface Worth {
  assets: number
  debts: number
  net: number
  liquid: number
  /** Cash-like money (cash, checking, wallet, savings): what an emergency could draw on. */
  reserves: number
  /** Balance of savings and investment accounts (not liquid, not debt), as Cuentas groups them. */
  saved: number
  /** What people owe you: your money in other hands, counted in `assets`. */
  owed: number
  credit: { used: number; limit: number }
  /** Card payments to come, by date. */
  dues: CardDue[]
}

export function worth(ctx: Ctx, bal: Map<string, number>, at: ISODate = ctx.today, cards: CardState[] = at === ctx.today ? cardStates(ctx, bal) : []): Worth {
  let assets = 0
  let debts = 0
  let liquid = 0
  let reserves = 0
  let saved = 0
  let used = 0
  let limit = 0
  for (const a of ctx.data.accounts) {
    if (a.archived) continue
    const v = toBase(ctx, bal.get(a.id) ?? 0, a.currency)
    if (v >= 0) assets += v
    else debts += -v
    if (a.liquid && !isDebtType(a.type)) liquid += v
    if (!a.liquid && !isDebtType(a.type)) saved += v
    if (a.type === 'savings' || a.type === 'cash' || a.type === 'checking' || a.type === 'wallet') reserves += Math.max(0, v)
    if (a.type === 'credit') {
      used += Math.max(0, -v)
      limit += a.creditLimit ? toBase(ctx, a.creditLimit, a.currency) : 0
    }
  }
  const owed = owedAt(ctx.data.receivables, at)
  assets += owed
  return { assets, debts, net: assets - debts, liquid, reserves, saved, owed, credit: { used, limit }, dues: cardDues(ctx, cards) }
}

export function netWorthSeries(ctx: Ctx, months = 12): { date: ISODate; value: number }[] {
  const out: { date: ISODate; value: number }[] = []
  let p = ctx.period
  const ends: ISODate[] = []
  for (let i = 0; i < months; i++) {
    ends.unshift(i === 0 ? ctx.today : p.end)
    p = shiftPeriod(p, -1, ctx.s.startDay)
  }
  const first = ctx.data.accounts.reduce<ISODate | null>((m, a) => (!m || a.openingDate < m ? a.openingDate : m), null)
  for (const end of ends) {
    if (first && end < first) continue
    out.push({ date: end, value: worth(ctx, balances(ctx, end), end).net })
  }
  return out
}

// --- Period summaries --------------------------------------------------------

export interface BizTotals {
  income: number
  expense: number
  /** Money per category of the business, income and expense categories alike. */
  byCat: Map<string, number>
}

export interface Summary {
  /** Everything that came in and went out, businesses included (cash flow). */
  income: number
  expense: number
  net: number
  byCat: Map<string, number>
  incomeByCat: Map<string, number>
  /** Personal spending only: what a business spends is in `biz`. */
  byGroup: Record<Group, number>
  byPayee: Map<string, number>
  fixed: number
  flexible: number
  nonmonthly: number
  count: number
  /** Each business's money in and out, by business id. */
  biz: Map<string, BizTotals>
  bizIncome: number
  bizExpense: number
}

const UNCAT = 'otros'

export function catOf(ctx: Ctx, id: string | undefined): Category | undefined {
  return id ? ctx.cat.get(id) : undefined
}

/** The business a category belongs to, if any: its money counts there, not as personal spending. */
export function bizOf(ctx: Ctx, categoryId: string | undefined): string | undefined {
  const id = categoryId ? ctx.cat.get(categoryId)?.businessId : undefined
  return id && ctx.biz.has(id) ? id : undefined
}

export const isBizCat = (ctx: Ctx, c: Category) => !!c.businessId && ctx.biz.has(c.businessId)

/** An expense by category: its splits, or the whole amount, in base currency. */
export function expenseParts(ctx: Ctx, t: Tx, v = txBase(ctx, t)): { c: string; v: number }[] {
  return t.splits?.length ? t.splits.map((p) => ({ c: p.categoryId, v: toBase(ctx, p.amount, accCurrency(ctx, t.accountId)) })) : [{ c: t.categoryId ?? UNCAT, v }]
}

/** The part of an expense that a business paid for. */
function bizShare(ctx: Ctx, t: Tx, v: number): number {
  if (!ctx.biz.size) return 0
  let out = 0
  for (const p of expenseParts(ctx, t, v)) if (bizOf(ctx, p.c)) out += p.v
  return Math.min(v, out)
}

/** Is this expense part of the fixed commitments (bills) rather than day-to-day spending? */
export function isBill(ctx: Ctx, t: Tx): boolean {
  if (t.recurringId) return true
  const c = catOf(ctx, t.categoryId)
  return c?.flex === 'fixed' || c?.group === 'savings'
}

export function summarize(ctx: Ctx, start: ISODate, end: ISODate, accountIds?: Set<string>): Summary {
  const s: Summary = {
    income: 0,
    expense: 0,
    net: 0,
    byCat: new Map(),
    incomeByCat: new Map(),
    byGroup: { needs: 0, wants: 0, savings: 0, income: 0 },
    byPayee: new Map(),
    fixed: 0,
    flexible: 0,
    nonmonthly: 0,
    count: 0,
    biz: new Map(),
    bizIncome: 0,
    bizExpense: 0,
  }
  const addBiz = (id: string, cat: string, v: number, kind: 'income' | 'expense') => {
    let b = s.biz.get(id)
    if (!b) s.biz.set(id, (b = { income: 0, expense: 0, byCat: new Map() }))
    b[kind] += v
    b.byCat.set(cat, (b.byCat.get(cat) ?? 0) + v)
  }
  for (const t of ctx.data.txs) {
    if (t.date < start) break
    if (t.date > end) continue
    if (accountIds && !accountIds.has(t.accountId)) continue
    if (t.type !== 'expense' && t.type !== 'income') continue
    const v = txBase(ctx, t)
    s.count++
    if (t.type === 'income') {
      s.income += v
      const k = t.categoryId ?? 'otros_ingresos'
      s.incomeByCat.set(k, (s.incomeByCat.get(k) ?? 0) + v)
      const b = bizOf(ctx, t.categoryId)
      if (b) {
        s.bizIncome += v
        addBiz(b, k, v, 'income')
      }
      continue
    }
    s.expense += v
    s.byPayee.set(t.payee || 'Sin nombre', (s.byPayee.get(t.payee || 'Sin nombre') ?? 0) + v)
    for (const p of expenseParts(ctx, t, v)) {
      s.byCat.set(p.c, (s.byCat.get(p.c) ?? 0) + p.v)
      const b = bizOf(ctx, p.c)
      if (b) {
        s.bizExpense += p.v
        addBiz(b, p.c, p.v, 'expense')
        continue
      }
      const c = catOf(ctx, p.c)
      const g = c?.group && c.group !== 'income' ? c.group : 'wants'
      s.byGroup[g] += p.v
      const flex = t.recurringId ? 'fixed' : (c?.flex ?? 'flexible')
      s[flex] += p.v
    }
  }
  s.net = s.income - s.expense
  return s
}

export function dailySpend(ctx: Ctx, start: ISODate, end: ISODate): Map<ISODate, number> {
  const out = new Map<ISODate, number>()
  for (const t of ctx.data.txs) {
    if (t.date < start) break
    if (t.date > end || t.type !== 'expense') continue
    out.set(t.date, (out.get(t.date) ?? 0) + txBase(ctx, t))
  }
  return out
}

export interface FlowPoint {
  period: Period
  income: number
  expense: number
  /** What the businesses spent, inside `expense`. */
  bizExpense: number
  /** Each business's money in and out in this period. */
  biz: Map<string, BizTotals>
}

/** Money in and out for the n periods ending with `last` (oldest first). */
export function cashflow(ctx: Ctx, periods = 6, last: Period = ctx.period): FlowPoint[] {
  const out: FlowPoint[] = []
  let p = last
  for (let i = 0; i < periods; i++) {
    const s = summarize(ctx, p.start, p.end)
    out.unshift({ period: p, income: s.income, expense: s.expense, bizExpense: s.bizExpense, biz: s.biz })
    p = shiftPeriod(p, -1, ctx.s.startDay)
  }
  return out
}

export interface Averages {
  byCat: Map<string, number>
  /** All money in and out, businesses included. */
  expense: number
  income: number
  needs: number
  months: number
  /** What the businesses spent, inside `expense`. */
  bizExpense: number
  /** Personal spending: `expense` without the businesses' costs. */
  ownExpense: number
  /** What the person really earns: `income` less the businesses' costs. */
  earned: number
}

/** Average monthly spending per category over the last n complete periods. */
export function averages(ctx: Ctx, n = 3): Averages {
  let p = shiftPeriod(ctx.period, -1, ctx.s.startDay)
  const byCat = new Map<string, number>()
  let expense = 0
  let income = 0
  let needs = 0
  let bizExpense = 0
  let months = 0
  const first = ctx.data.txs.length ? ctx.data.txs[ctx.data.txs.length - 1].date : ctx.today
  for (let i = 0; i < n; i++) {
    if (p.end < first) break
    const s = summarize(ctx, p.start, p.end)
    months++
    expense += s.expense
    income += s.income
    needs += s.byGroup.needs
    bizExpense += s.bizExpense
    for (const [k, v] of s.byCat) byCat.set(k, (byCat.get(k) ?? 0) + v)
    p = shiftPeriod(p, -1, ctx.s.startDay)
  }
  if (months) {
    for (const [k, v] of byCat) byCat.set(k, Math.round(v / months))
    expense = Math.round(expense / months)
    income = Math.round(income / months)
    needs = Math.round(needs / months)
    bizExpense = Math.round(bizExpense / months)
  }
  return { byCat, expense, income, needs, months, bizExpense, ownExpense: expense - bizExpense, earned: income - bizExpense }
}

// --- Budgets -------------------------------------------------------------------

export const budgetAmount = (b: Budget | undefined, key: string) => (b ? (b.overrides?.[key] ?? b.amount) : 0)

export type Pace = 'ok' | 'ahead' | 'over' | 'none'

export interface BudgetLine {
  cat: Category
  budget: number
  carry: number
  available: number
  spent: number
  left: number
  pct: number
  pace: Pace
  expected: number
}

export function elapsedShare(p: Period, today: ISODate): number {
  if (today < p.start) return 0
  if (today > p.end) return 1
  return (diffDays(today, p.start) + 1) / (diffDays(p.end, p.start) + 1)
}

export function budgetLines(ctx: Ctx, p: Period, sum = summarize(ctx, p.start, p.end)): BudgetLine[] {
  const out: BudgetLine[] = []
  const elapsed = elapsedShare(p, ctx.today)
  for (const c of ctx.data.categories) {
    if (c.kind !== 'expense' || c.archived || isBizCat(ctx, c)) continue
    const b = ctx.data.budgets[c.id]
    const budget = budgetAmount(b, p.key)
    const spent = sum.byCat.get(c.id) ?? 0
    if (!budget && !spent) continue
    let carry = 0
    if (b?.rollover) {
      let q = shiftPeriod(p, -1, ctx.s.startDay)
      for (let i = 0; i < 6; i++) {
        if (q.end < toISO(new Date(ctx.s.createdAt || 0))) break
        const prevSpent = summarize(ctx, q.start, q.end).byCat.get(c.id) ?? 0
        carry += budgetAmount(b, q.key) - prevSpent
        q = shiftPeriod(q, -1, ctx.s.startDay)
      }
    }
    const available = budget + carry
    const expected = Math.round(available * elapsed)
    let pace: Pace = 'none'
    if (budget || carry) {
      if (spent > available) pace = 'over'
      else if (c.flex === 'flexible' && elapsed < 1 && spent > expected * 1.1 && spent > available * 0.25) pace = 'ahead'
      else pace = 'ok'
    }
    out.push({ cat: c, budget, carry, available, spent, left: available - spent, pct: available > 0 ? spent / available : spent > 0 ? 1 : 0, pace, expected })
  }
  return out
}

/** Nice rounding for suggested budgets. */
export function niceRound(cents: number): number {
  const v = cents / 100
  const step = v >= 10_000 ? 500 : v >= 2_000 ? 100 : v >= 500 ? 50 : v >= 100 ? 10 : 5
  return Math.ceil(v / step) * step * 100
}

// --- Income, bills and savings for a period --------------------------------------

export interface PeriodPlan {
  received: number
  upcomingIncome: number
  plannedIncome: number
  /** What the businesses spent this period: it comes out of the income, never out of the personal budget. */
  bizCosts: number
  billsPaid: number
  billsUpcoming: number
  /** Unpaid bills due before the next income (or the period's end): what today's cash must cover. */
  billsBeforeIncome: number
  savingsPlan: number
  savingsDone: number
  flexSpent: number
  flexSpentToday: number
  /** Of today's spending, what left the day-to-day accounts: a purchase on a card takes no money yet. */
  cashSpentToday: number
  nextIncome: ISODate | null
}

export function goalMonthly(g: Goal, today: ISODate): number {
  if (g.monthly) return g.monthly
  const saved = goalSaved(g)
  if (!g.targetDate || saved >= g.target) return 0
  const months = Math.max(1, Math.ceil(diffDays(g.targetDate, today) / 30.44))
  return Math.ceil((g.target - saved) / months / 100) * 100
}

export const goalSaved = (g: Goal) => g.contributions.reduce((s, c) => s + c.amount, 0)

export function periodPlan(ctx: Ctx, p: Period = ctx.period): PeriodPlan {
  const { today } = ctx
  let received = 0
  let bizCosts = 0
  let billsPaid = 0
  let flexSpent = 0
  let flexSpentToday = 0
  let cashSpentToday = 0
  for (const t of ctx.data.txs) {
    if (t.date < p.start) break
    if (t.date > p.end) continue
    const v = txBase(ctx, t)
    if (t.type === 'income') received += v
    else if (t.type === 'expense') {
      const biz = bizShare(ctx, t, v)
      bizCosts += biz
      const own = v - biz
      if (own <= 0) continue
      if (isBill(ctx, t)) billsPaid += own
      else {
        flexSpent += own
        if (t.date === today) {
          flexSpentToday += own
          if (ctx.acc.get(t.accountId)?.liquid) cashSpentToday += own
        }
      }
    }
  }
  let upcomingIncome = 0
  let billsUpcoming = 0
  let billsBeforeIncome = 0
  let nextIncome: ISODate | null = null
  let hasIncomeRec = false
  // The next pay day may fall after this period ends (monthly pay on the 1st).
  for (const r of ctx.data.recurring) {
    if (!r.active || r.type !== 'income') continue
    const nx = occurrences(r, addDays(today, 1), addDays(today, 62), 1)[0]
    if (nx && (!nextIncome || nx < nextIncome)) nextIncome = nx
  }
  const horizon = nextIncome && nextIncome <= p.end ? nextIncome : addDays(p.end, 1)
  for (const r of ctx.data.recurring) {
    if (!r.active) continue
    const amt = recurringBase(ctx, r)
    const occ = occurrences(r, p.start, p.end)
    // overdue, still unconfirmed items count as upcoming
    const overdue = r.nextDate < p.start ? 1 : 0
    const n = occ.length + overdue
    if (r.type === 'income') {
      hasIncomeRec = true
      upcomingIncome += n * amt
    } else {
      billsUpcoming += n * amt
      // Charged to a card, it takes no cash until the card is paid.
      if (ctx.acc.get(r.accountId ?? '')?.type !== 'credit') billsBeforeIncome += (occ.filter((d) => d < horizon).length + overdue) * amt
    }
  }
  if (!hasIncomeRec && ctx.s.income) upcomingIncome = Math.max(0, ctx.s.income - received)
  let savingsPlan = 0
  let savingsDone = 0
  for (const g of ctx.data.goals) {
    if (g.archived) continue
    savingsPlan += goalMonthly(g, today)
    for (const c of g.contributions) if (c.date >= p.start && c.date <= p.end) savingsDone += c.amount
  }
  return {
    received,
    upcomingIncome,
    plannedIncome: received + upcomingIncome,
    bizCosts,
    billsPaid,
    billsUpcoming,
    billsBeforeIncome,
    savingsPlan,
    savingsDone,
    flexSpent,
    flexSpentToday,
    cashSpentToday,
    nextIncome,
  }
}

// --- Safe to spend ---------------------------------------------------------------

export interface SafeToSpend {
  basis: 'plan' | 'cash' | 'none'
  perDay: number
  today: number
  spentToday: number
  leftPeriod: number
  daysLeft: number
  flexBudget: number
  flexSpent: number
  plan: PeriodPlan
  liquid: number
  limitedByCash: boolean
  /** short: today's cash does not cover the bills due before the next income. */
  status: 'ok' | 'tight' | 'over' | 'short'
  /** Cash left after bills due before the next income (only with day-to-day accounts). */
  cashLeft: number | null
  /** Card payments due before the next income, counted in cashLeft. */
  cardsDue: number
}

export function flexBudgetFor(ctx: Ctx, plan: PeriodPlan, p: Period = ctx.period): { value: number; source: 'flex' | 'budgets' | 'income' | 'none' } {
  if (ctx.s.method === 'flex' && ctx.s.flexBudget) return { value: ctx.s.flexBudget, source: 'flex' }
  let sum = 0
  let any = false
  for (const c of ctx.data.categories) {
    if (c.kind !== 'expense' || c.flex === 'fixed' || c.group === 'savings' || isBizCat(ctx, c)) continue
    const b = ctx.data.budgets[c.id]
    if (b) {
      any = true
      sum += budgetAmount(b, p.key)
    }
  }
  if (any && ctx.s.method !== '503020') return { value: sum, source: 'budgets' }
  if (plan.plannedIncome > 0) {
    const income = plan.plannedIncome - plan.bizCosts
    let v = income - plan.billsPaid - plan.billsUpcoming - Math.max(plan.savingsPlan, plan.savingsDone)
    if (ctx.s.method === '503020') v = Math.min(v, Math.round((income * ctx.s.split.wants) / 100 + (income * ctx.s.split.needs) / 100 - plan.billsPaid - plan.billsUpcoming))
    return { value: Math.max(0, v), source: 'income' }
  }
  return { value: 0, source: 'none' }
}

export function safeToSpend(ctx: Ctx, w: Worth): SafeToSpend {
  const p = ctx.period
  const plan = periodPlan(ctx, p)
  const daysLeft = diffDays(p.end, ctx.today) + 1
  const fb = flexBudgetFor(ctx, plan, p)
  const spentBeforeToday = plan.flexSpent - plan.flexSpentToday
  let basis: SafeToSpend['basis'] = 'none'
  let perDay = 0
  let leftStart = 0
  if (fb.source !== 'none') {
    basis = 'plan'
    leftStart = fb.value - spentBeforeToday
    perDay = leftStart / daysLeft
  }
  // Cash check: money in day-to-day accounts must cover the bills due before the next income.
  // Savings for goals usually leave with that income, so they only count when none is coming.
  const hasLiquid = ctx.data.accounts.some((a) => a.liquid && !a.archived)
  let limitedByCash = false
  let cashLeft: number | null = null
  let cardsDue = 0
  if (hasLiquid) {
    const incomeSoon = !!plan.nextIncome && plan.nextIncome <= p.end
    const days = incomeSoon ? Math.max(1, diffDays(plan.nextIncome as ISODate, ctx.today)) : daysLeft
    const liquidStart = w.liquid + plan.cashSpentToday
    const horizon = incomeSoon ? (plan.nextIncome as ISODate) : addDays(p.end, 1)
    cardsDue = w.dues.filter((d) => d.date < horizon).reduce((sum, d) => sum + d.amount, 0)
    cashLeft = Math.round(liquidStart - plan.billsBeforeIncome - cardsDue - (incomeSoon ? 0 : Math.max(0, plan.savingsPlan - plan.savingsDone)) - ctx.s.buffer)
    const cashPerDay = cashLeft / days
    if (basis === 'none') {
      basis = 'cash'
      perDay = cashPerDay
      leftStart = cashLeft
    } else if (cashPerDay < perDay) {
      perDay = cashPerDay
      limitedByCash = true
    }
  }
  // Whole units: "per day" never needs cents.
  perDay = Math.round(perDay / 100) * 100
  const short = cashLeft !== null && cashLeft < 0 && (limitedByCash || basis === 'cash')
  const leftToday = perDay - plan.flexSpentToday
  const leftPeriod = Math.round(leftStart - plan.flexSpentToday)
  // With nothing left for the period there is nothing for today either: how far over it is, leftPeriod says.
  const today = short || leftPeriod < 0 ? 0 : leftToday
  const status: SafeToSpend['status'] = short ? 'short' : leftToday < 0 || leftPeriod < 0 ? 'over' : limitedByCash || (perDay > 0 && leftToday < perDay * 0.25) ? 'tight' : 'ok'
  return {
    basis,
    perDay,
    today,
    spentToday: plan.flexSpentToday,
    leftPeriod,
    daysLeft,
    flexBudget: fb.value,
    flexSpent: plan.flexSpent,
    plan,
    liquid: w.liquid,
    limitedByCash,
    status,
    cashLeft,
    cardsDue,
  }
}

// --- Forecast ----------------------------------------------------------------------

export interface Forecast {
  points: { date: ISODate; value: number }[]
  min: { date: ISODate; value: number }
  start: number
  end: number
  firstBelow: ISODate | null
  /** Day-to-day personal spending per day, from the last weeks. */
  avgDaily: number
  /** What the businesses leave (or take) per day, outside their recurring items. */
  bizDaily: number
  events: { date: ISODate; name: string; amount: number }[]
}

export function forecast(ctx: Ctx, w: Worth, days = 30): Forecast {
  const since = addDays(ctx.today, -90)
  const firstTx = ctx.data.txs.length ? ctx.data.txs[ctx.data.txs.length - 1].date : ctx.today
  const span = Math.max(14, Math.min(90, diffDays(ctx.today, firstTx > since ? firstTx : since)))
  let flex = 0
  let biz = 0
  for (const t of ctx.data.txs) {
    if (t.date < since) break
    if (t.date >= ctx.today) continue
    if (t.type === 'income') {
      // A business's recurring income is already among the events below.
      if (!t.recurringId && bizOf(ctx, t.categoryId)) biz += txBase(ctx, t)
    } else if (t.type === 'expense') {
      const v = txBase(ctx, t)
      const share = bizShare(ctx, t, v)
      if (share && !t.recurringId) biz -= share
      if (v - share > 0 && !isBill(ctx, t)) flex += v - share
    }
  }
  const avgDaily = Math.round(flex / span)
  const bizDaily = Math.round(biz / span)
  const end = addDays(ctx.today, days)
  const byDay = new Map<ISODate, number>()
  const events: Forecast['events'] = []
  for (const r of ctx.data.recurring) {
    if (!r.active) continue
    const acc = r.accountId ? ctx.acc.get(r.accountId) : undefined
    if (acc && !acc.liquid) continue
    const amt = recurringBase(ctx, r) * (r.type === 'income' ? 1 : -1)
    for (const d0 of occurrences(r, '0000-01-01', end, 40)) {
      const d = d0 <= ctx.today ? addDays(ctx.today, 1) : d0
      byDay.set(d, (byDay.get(d) ?? 0) + amt)
      events.push({ date: d, name: r.name, amount: amt })
    }
  }
  // Purchases still to come are in the daily average; what is owed today is paid when each statement falls due.
  for (const c of w.dues) {
    if (c.date > end) continue
    const d = c.date <= ctx.today ? addDays(ctx.today, 1) : c.date
    byDay.set(d, (byDay.get(d) ?? 0) - c.amount)
    events.push({ date: d, name: `Pago de ${c.name}`, amount: -c.amount })
  }
  let v = w.liquid
  const points = [{ date: ctx.today, value: v }]
  let min = { date: ctx.today, value: v }
  let firstBelow: ISODate | null = v < 0 ? ctx.today : null
  for (let i = 1; i <= days; i++) {
    const d = addDays(ctx.today, i)
    v += (byDay.get(d) ?? 0) - avgDaily + bizDaily
    points.push({ date: d, value: v })
    if (v < min.value) min = { date: d, value: v }
    if (firstBelow === null && v < 0) firstBelow = d
  }
  return { points, min, start: w.liquid, end: v, firstBelow, avgDaily, bizDaily, events: events.sort((a, b) => (a.date < b.date ? -1 : 1)) }
}
