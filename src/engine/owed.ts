import type { AppData, OwedPayment, Receivable, Settings, Tx, TxSource } from '../data/types'
import { diffDays, type ISODate } from '../lib/dates'
import { mergeEntries } from '../lib/merge'
import { convert, exchange } from '../lib/money'
import { norm, uid } from '../lib/text'

/** What came back so far (up to a day, if given). */
export const paidOf = (r: Receivable, upTo: ISODate = '9999-12-31') => r.payments.reduce((s, p) => (p.date <= upTo ? s + p.amount : s), 0)

/** What is still owed: nothing once it is settled or written off. */
export const leftOf = (r: Receivable) => (r.closedAt ? 0 : Math.max(0, r.amount - paidOf(r)))

export const isOpen = (r: Receivable) => leftOf(r) > 0

/** Owed by now. The month a client started to pay ahead is not, until its day comes. */
export const isOwed = (r: Receivable, today: ISODate) => isOpen(r) && !(r.clientId && r.date > today)

/** Your money in other hands at the end of a day: it counts in what you have. */
export function owedAt(rs: Receivable[], date: ISODate): number {
  let v = 0
  for (const r of rs) {
    if (r.date > date || (r.closedAt && r.closedAt <= date)) continue
    v += Math.max(0, r.amount - paidOf(r, date))
  }
  return v
}

export type DueState = 'overdue' | 'today' | 'soon' | 'later' | 'none'

/** Where a debt stands against the day they said they would pay. `days` counts either way from today. */
export function dueOf(r: Receivable, today: ISODate): { state: DueState; days: number } {
  if (!r.due) return { state: 'none', days: 0 }
  const d = diffDays(r.due, today)
  if (d < 0) return { state: 'overdue', days: -d }
  if (d === 0) return { state: 'today', days: 0 }
  return { state: d <= 7 ? 'soon' : 'later', days: d }
}

export interface Debtor {
  person: string
  left: number
  /** Their open debts, the most urgent first. */
  items: Receivable[]
  overdue: number
  /** The first day one of their debts falls due. */
  next?: ISODate
}

const urgency = (r: Receivable) => r.due ?? '9999-12-31'

/** Who owes you, the most urgent first: overdue, then by due day, then the biggest. */
export function debtors(rs: Receivable[], today: ISODate): Debtor[] {
  const by = new Map<string, Debtor>()
  for (const r of rs) {
    if (!isOwed(r, today)) continue
    const left = leftOf(r)
    const key = norm(r.person)
    let d = by.get(key)
    if (!d) by.set(key, (d = { person: r.person.trim(), left: 0, items: [], overdue: 0 }))
    d.left += left
    d.items.push(r)
    if (r.due && r.due < today) d.overdue += left
    if (r.due && (!d.next || r.due < d.next)) d.next = r.due
  }
  const out = [...by.values()]
  for (const d of out) d.items.sort((a, b) => (urgency(a) < urgency(b) ? -1 : urgency(a) > urgency(b) ? 1 : leftOf(b) - leftOf(a)))
  return out.sort((a, b) => (b.overdue > 0 ? 1 : 0) - (a.overdue > 0 ? 1 : 0) || ((a.next ?? '9999') < (b.next ?? '9999') ? -1 : (a.next ?? '9999') > (b.next ?? '9999') ? 1 : b.left - a.left))
}

/** Everyone you have lent to or sold to on credit, for suggestions. */
export function knownPeople(rs: Receivable[]): string[] {
  const seen = new Map<string, string>()
  for (const r of rs) if (!seen.has(norm(r.person))) seen.set(norm(r.person), r.person.trim())
  return [...seen.values()]
}

// --- the movements a debt made ------------------------------------------------------------------

/** How a movement belongs to a debt: the loan leaving your account, or a payment coming back. */
export interface OwedLink {
  r: Receivable
  role: 'out' | 'pay'
  paymentId?: string
}

/** Every movement a debt made, by its id. */
export function owedLinks(rs: Receivable[]): Map<string, OwedLink> {
  const m = new Map<string, OwedLink>()
  for (const r of rs) {
    if (r.txId) m.set(r.txId, { r, role: 'out' })
    for (const p of r.payments) if (p.txId) m.set(p.txId, { r, role: 'pay', paymentId: p.id })
  }
  return m
}

/** Settled or open again, after its payments changed. */
function reclose(r: Receivable): Receivable {
  const paid = paidOf(r)
  if (r.forgiven !== undefined && r.closedAt) {
    const rest = Math.max(0, r.amount - paid)
    if (rest > 0) r.forgiven = rest
    else delete r.forgiven
    return r
  }
  if (paid >= r.amount) {
    if (!r.closedAt) r.closedAt = r.payments.reduce((d, p) => (p.date > d ? p.date : d), r.date)
  } else delete r.closedAt
  return r
}

/**
 * The debt after one of its movements was changed by hand (`next`, its amount already in your main
 * currency) or deleted (`null`). The debt follows the movement, so the two never disagree.
 */
export function owedAfterTx(link: OwedLink, next: { date: ISODate; base: number; accountId: string } | null): Receivable {
  const r: Receivable = { ...link.r, payments: link.r.payments.map((p) => ({ ...p })) }
  if (link.role === 'out') {
    if (!next) {
      // The loan stays: it just no longer says it left one of your accounts.
      delete r.txId
      delete r.accountId
    } else {
      r.date = next.date
      r.accountId = next.accountId
      r.amount = Math.max(next.base, paidOf(link.r))
    }
    return reclose(r)
  }
  const i = r.payments.findIndex((p) => p.id === link.paymentId)
  if (i < 0) return r
  if (!next) {
    const [gone] = r.payments.splice(i, 1)
    r.dropped = [...(r.dropped ?? []), gone.id]
  } else r.payments[i] = { ...r.payments[i], date: next.date, amount: next.base, accountId: next.accountId, at: Date.now() }
  return reclose(r)
}

/** Base-currency cents in an account's own currency. */
function inAccount(data: AppData, s: Settings, cents: number, accountId: string): number {
  return exchange(cents, s.baseCurrency, data.accounts.find((a) => a.id === accountId)?.currency ?? s.baseCurrency, s) ?? cents
}

/** An account's currency when you have not said what it is worth: a debt cannot be counted from it. */
export function unpriced(data: AppData, s: Settings, accountId: string | undefined): string | undefined {
  const currency = data.accounts.find((a) => a.id === accountId)?.currency ?? s.baseCurrency
  return exchange(1, currency, s.baseCurrency, s) === null ? currency : undefined
}

/** Who writes a movement and when, when it does not come from a form. */
export interface Stamp {
  source: TxSource
  at: number
}

/** The money lent leaving your account: its balance goes down, but it is not an expense. */
export function loanTx(data: AppData, s: Settings, r: Receivable, accountId: string, prev?: Tx, by?: Stamp): Tx {
  const t: Tx = { id: prev?.id ?? uid(), date: r.date, amount: -inAccount(data, s, r.amount, accountId), type: 'adjust', accountId, payee: `Préstamo a ${r.person}`, source: by?.source ?? 'manual', createdAt: prev?.createdAt ?? by?.at ?? Date.now() }
  if (r.concept && r.concept !== 'Préstamo') t.note = r.concept
  return t
}

export const loanBackPayee = (person: string) => `Pago de ${person}`

/** The movement a payment makes: income in the sale's category, or the loan coming back (not income). */
export function paymentTx(data: AppData, s: Settings, r: Receivable, amount: number, accountId: string, date: ISODate, by?: Stamp): Tx {
  const v = inAccount(data, s, amount, accountId)
  const base = { id: uid(), date, accountId, source: by?.source ?? ('manual' as const), createdAt: by?.at ?? Date.now(), ...(r.concept ? { note: r.concept } : {}) }
  if (r.kind === 'loan') return { ...base, type: 'adjust', amount: v, payee: loanBackPayee(r.person) }
  const cat = r.categoryId && data.categories.some((c) => c.id === r.categoryId) ? r.categoryId : data.categories.some((c) => c.id === 'otros_ingresos') ? 'otros_ingresos' : undefined
  return { ...base, type: 'income', amount: v, payee: r.person, ...(cat ? { categoryId: cat } : {}) }
}

export const samePerson = (a: string, b: string) => norm(a) === norm(b)

/**
 * A payment written on a debt, with the movement it makes. `amount` is what it takes off the debt, in base-currency
 * cents; `cents`, what reached the account in its own currency, when that is known.
 */
export function pay(data: AppData, s: Settings, r: Receivable, amount: number, p: { accountId: string; date: ISODate; cents?: number }, by?: Stamp): { r: Receivable; tx: Tx } {
  const tx = paymentTx(data, s, r, amount, p.accountId, p.date, by)
  if (p.cents !== undefined) tx.amount = p.cents
  let id = uid(8)
  // What settles a client's month is the same payment on every device: marked on two before they sync, it is one income.
  // It is named after what was paid before it, so one that comes later, if the fee goes up, is another.
  const whole = `full-${paidOf(r)}`
  if (r.clientId && amount >= leftOf(r) && !r.payments.some((x) => x.id === whole) && !r.dropped?.includes(whole)) {
    id = whole
    tx.id = `${r.id}-${paidOf(r)}`
  }
  const next: Receivable = { ...r, payments: [...r.payments, { id, date: p.date, amount, accountId: p.accountId, txId: tx.id, at: by?.at ?? Date.now() }] }
  delete next.virtual
  return { r: reclose(next), tx }
}

type OwedItem = { kind: 'receivables'; item: Receivable }
type OwedId = { kind: 'receivables'; id: string }

/**
 * How to take back what was written on some debts: each one as it was, its new payments deleted everywhere (undone after
 * they reached another device, they must not come back from there). One that was not written down before goes away.
 */
export function undoOf(before: Receivable[], after: Receivable[]): { lists: OwedItem[]; removes: OwedId[] } {
  const was = new Map(before.map((r) => [r.id, r]))
  const lists: OwedItem[] = []
  const removes: OwedId[] = []
  for (const r of after) {
    const old = was.get(r.id)
    if (!old || old.virtual) {
      removes.push({ kind: 'receivables', id: r.id })
      continue
    }
    const had = new Set(old.payments.map((p) => p.id))
    const added = r.payments.filter((p) => !had.has(p.id)).map((p) => p.id)
    lists.push({ kind: 'receivables', item: added.length ? { ...old, dropped: [...(old.dropped ?? []), ...added] } : old })
  }
  return { lists, removes }
}

/**
 * What a payment settles: the debt of that very amount when there is one, or the most urgent first until the money runs
 * out. `amount` and `rest` are in the account's currency; the rest was not owed.
 */
export function payDebts(
  data: AppData,
  s: Settings,
  rs: Receivable[],
  p: { person: string; amount: number; accountId: string; date: ISODate },
  today: ISODate,
  by?: Stamp,
): { debts: Receivable[]; txs: Tx[]; rest: number } {
  const items = debtors(rs, today).find((d) => samePerson(d.person, p.person))?.items ?? []
  const cur = data.accounts.find((a) => a.id === p.accountId)?.currency ?? s.baseCurrency
  const total = convert(p.amount, cur, s.baseCurrency, s.rates)
  const exact = items.find((r) => leftOf(r) === total)
  const debts: Receivable[] = []
  const txs: Tx[] = []
  let left = total
  let rest = p.amount
  for (const r of exact ? [exact] : items) {
    if (left <= 0) break
    const part = Math.min(left, leftOf(r))
    left -= part
    // In another currency, the last one takes the cents that rounding left behind.
    const done = pay(data, s, r, part, { ...p, cents: left <= 0 ? rest : undefined }, by)
    rest -= done.tx.amount
    txs.push(done.tx)
    debts.push(done.r)
  }
  return { debts, txs, rest: Math.max(0, rest) }
}

/** A payment put back after deleting it: with an id of its own, its old one stays deleted everywhere. */
export const withPayment = (r: Receivable, p: OwedPayment): Receivable => reclose({ ...r, payments: [...r.payments, { ...p, id: uid(8), at: Date.now() }] })

/**
 * The same debt, changed on this device and on another before they synced. This device's own edits
 * win, as everywhere else, but the payments of both copies stay (the newer copy of one changed on
 * both), and one deleted on either side stays deleted: a payment is never income on one side and
 * missing from what the person still owes.
 */
export function mergeOwed(remote: Receivable, local: Receivable): Receivable {
  const { list, dropped } = mergeEntries({ list: remote.payments, dropped: remote.dropped }, { list: local.payments, dropped: local.dropped })
  const r: Receivable = { ...local, payments: list }
  if (dropped.length) r.dropped = dropped
  return reclose(r)
}
