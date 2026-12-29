import type { AppData, Freq, Recurring, Tx } from '../data/types'
import { addDays, addMonths, diffDays, parseISO, toISO, daysInMonth, type ISODate } from '../lib/dates'
import { merchantKey, uid } from '../lib/text'
import { FREQ_PER_MONTH } from '../data/defaults'

/** The occurrence after `date` for a frequency. */
export function nextAfter(date: ISODate, freq: Freq): ISODate {
  switch (freq) {
    case 'weekly':
      return addDays(date, 7)
    case 'biweekly':
      return addDays(date, 14)
    case 'semimonthly': {
      const d = parseISO(date)
      const last = daysInMonth(d.getFullYear(), d.getMonth())
      if (d.getDate() < 15) return toISO(new Date(d.getFullYear(), d.getMonth(), 15, 12))
      if (d.getDate() < last) return toISO(new Date(d.getFullYear(), d.getMonth(), last, 12))
      return toISO(new Date(d.getFullYear(), d.getMonth() + 1, 15, 12))
    }
    case 'monthly':
      return addMonths(date, 1)
    case 'bimonthly':
      return addMonths(date, 2)
    case 'quarterly':
      return addMonths(date, 3)
    case 'semiannual':
      return addMonths(date, 6)
    case 'yearly':
      return addMonths(date, 12)
  }
}

/** Dates of a recurring item between from and to (inclusive), starting at its nextDate. */
export function occurrences(r: Recurring, from: ISODate, to: ISODate, max = 60): ISODate[] {
  const out: ISODate[] = []
  if (!r.active) return out
  let d = r.nextDate
  let guard = 0
  while (d <= to && guard++ < 400) {
    if (d >= from) out.push(d)
    if (out.length >= max) break
    d = nextAfter(d, r.freq)
  }
  return out
}

export const monthlyEquivalent = (r: Recurring) => Math.round(r.amount * FREQ_PER_MONTH[r.freq])
/** What a change of `cents` in each payment adds up to in a year. */
export const perYear = (r: Recurring, cents: number) => Math.round(cents * FREQ_PER_MONTH[r.freq] * 12)

export function dueToConfirm(data: AppData, today: ISODate): Recurring[] {
  return data.recurring.filter((r) => r.active && r.nextDate <= today)
}

export interface Upcoming {
  r: Recurring
  date: ISODate
  days: number
}

export function upcoming(data: AppData, today: ISODate, days: number): Upcoming[] {
  const end = addDays(today, days)
  const out: Upcoming[] = []
  for (const r of data.recurring) {
    for (const d of occurrences(r, addDays(today, 1), end, 6)) out.push({ r, date: d, days: diffDays(d, today) })
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/** How many days away from its day a payment is still taken for that one. */
const NEAR: Record<Freq, number> = { weekly: 3, biweekly: 6, semimonthly: 6, monthly: 12, bimonthly: 20, quarterly: 25, semiannual: 30, yearly: 30 }

/** "Altice" and "Altice factura", whichever way round. */
function sameMerchant(a: string, b: string): boolean {
  const [x, y] = [merchantKey(a), merchantKey(b)]
  return !!x && !!y && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `))
}

/** A movement already written down by hand that looks like this payment: confirming it as well would count it twice. */
export function alreadyNoted(data: AppData, r: Recurring): Tx | undefined {
  const near = NEAR[r.freq]
  const since = addDays(r.nextDate, -near)
  const currency = new Map(data.accounts.map((a) => [a.id, a.currency]))
  let best: Tx | undefined
  let bestOff = near + 1
  for (const t of data.txs) {
    if (t.date < since) break
    const off = Math.abs(diffDays(t.date, r.nextDate))
    if (off >= bestOff || t.type !== r.type || t.recurringId) continue
    // Paid from an account in another currency, the two amounts cannot be compared: the name is enough.
    const likely = currency.get(t.accountId) !== currency.get(r.accountId ?? t.accountId) || (t.amount > r.amount * 0.5 && t.amount < r.amount * 2)
    const alike = likely && sameMerchant(t.payee, r.name)
    const equal = t.amount === r.amount && !!r.categoryId && t.categoryId === r.categoryId && t.accountId === r.accountId
    if (!alike && !equal) continue
    best = t
    bestOff = off
  }
  return best
}

/** The transaction that records one occurrence, and the item moved to its next date. */
export function confirmOccurrence(r: Recurring, date: ISODate, amount = r.amount, accountId?: string): { tx: Tx; next: Recurring } {
  const tx: Tx = {
    id: `rec-${r.id}-${date}`,
    date,
    amount,
    type: r.type,
    accountId: accountId ?? r.accountId ?? '',
    categoryId: r.categoryId,
    payee: r.name,
    recurringId: r.id,
    source: 'recurring',
    createdAt: Date.now(),
  }
  const history = [...r.history]
  const last = history[history.length - 1]
  if (!last || last.amount !== amount) history.push({ date, amount })
  return { tx, next: { ...r, amount, nextDate: nextAfter(date, r.freq), history: history.slice(-12) } }
}

export interface PriceChange {
  r: Recurring
  from: number
  to: number
  date: ISODate
  pct: number
}

export function priceChanges(data: AppData, today: ISODate, withinDays = 120): PriceChange[] {
  const out: PriceChange[] = []
  for (const r of data.recurring) {
    if (!r.active || r.type !== 'expense' || r.history.length < 2) continue
    const a = r.history[r.history.length - 2]
    const b = r.history[r.history.length - 1]
    if (b.amount > a.amount && diffDays(today, b.date) <= withinDays) out.push({ r, from: a.amount, to: b.amount, date: b.date, pct: (b.amount - a.amount) / a.amount })
  }
  return out
}

// --- Detecting repeating charges in history ---------------------------------

export interface Detected {
  key: string
  name: string
  amount: number
  freq: Freq
  last: ISODate
  next: ISODate
  count: number
  categoryId?: string
  accountId: string
  type: 'expense' | 'income'
  subscription: boolean
}

const FREQ_WINDOWS: [Freq, number, number][] = [
  ['weekly', 6, 8],
  ['biweekly', 13, 16],
  ['monthly', 27, 34],
  ['bimonthly', 56, 65],
  ['quarterly', 85, 97],
  ['yearly', 350, 380],
]

export function detectRecurring(data: AppData, today: ISODate): Detected[] {
  const since = addDays(today, -400)
  const groups = new Map<string, Tx[]>()
  for (const t of data.txs) {
    if (t.date < since || (t.type !== 'expense' && t.type !== 'income') || t.recurringId) continue
    const k = `${t.type}:${merchantKey(t.payee)}`
    if (k.endsWith(':')) continue
    const arr = groups.get(k)
    if (arr) arr.push(t)
    else groups.set(k, [t])
  }
  const known = new Set(data.recurring.map((r) => merchantKey(r.name)))
  const out: Detected[] = []
  for (const [k, list] of groups) {
    if (list.length < 3) continue
    const key = k.slice(k.indexOf(':') + 1)
    if (known.has(key)) continue
    const sorted = [...list].sort((a, b) => (a.date < b.date ? -1 : 1))
    const gaps: number[] = []
    for (let i = 1; i < sorted.length; i++) gaps.push(diffDays(sorted[i].date, sorted[i - 1].date))
    const g = [...gaps].sort((a, b) => a - b)
    const median = g[Math.floor(g.length / 2)]
    const win = FREQ_WINDOWS.find(([, lo, hi]) => median >= lo && median <= hi)
    if (!win) continue
    const regular = gaps.filter((x) => x >= win[1] * 0.8 && x <= win[2] * 1.2).length / gaps.length
    if (regular < 0.75) continue
    const amounts = sorted.map((t) => t.amount).sort((a, b) => a - b)
    const mAmt = amounts[Math.floor(amounts.length / 2)]
    const similar = sorted.filter((t) => Math.abs(t.amount - mAmt) <= mAmt * 0.2).length / sorted.length
    if (similar < 0.75) continue
    const last = sorted[sorted.length - 1]
    // Stale: the last one is long overdue.
    if (diffDays(today, last.date) > win[2] * 1.6) continue
    let next = nextAfter(last.date, win[0])
    while (next < today) next = nextAfter(next, win[0])
    out.push({
      key,
      name: last.payee,
      amount: last.amount,
      freq: win[0],
      last: last.date,
      next,
      count: sorted.length,
      categoryId: last.categoryId,
      accountId: last.accountId,
      type: last.type as 'expense' | 'income',
      subscription: last.type === 'expense' && (last.categoryId === 'suscripciones' || mAmt < 60_000),
    })
  }
  return out.sort((a, b) => b.amount - a.amount)
}

export function recurringFromDetected(d: Detected): Recurring {
  return {
    id: uid(),
    name: d.name,
    type: d.type,
    amount: d.amount,
    accountId: d.accountId,
    categoryId: d.categoryId,
    freq: d.freq,
    nextDate: d.next,
    subscription: d.subscription,
    history: [{ date: d.last, amount: d.amount }],
    active: true,
    remindDays: 2,
    createdAt: Date.now(),
  }
}
