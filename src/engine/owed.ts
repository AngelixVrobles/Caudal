import type { OwedPayment, Receivable } from '../data/types'
import { diffDays, type ISODate } from '../lib/dates'
import { mergeEntries } from '../lib/merge'
import { norm, uid } from '../lib/text'

/** What came back so far (up to a day, if given). */
export const paidOf = (r: Receivable, upTo: ISODate = '9999-12-31') => r.payments.reduce((s, p) => (p.date <= upTo ? s + p.amount : s), 0)

/** What is still owed: nothing once it is settled or written off. */
export const leftOf = (r: Receivable) => (r.closedAt ? 0 : Math.max(0, r.amount - paidOf(r)))

export const isOpen = (r: Receivable) => leftOf(r) > 0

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
    const left = leftOf(r)
    if (left <= 0) continue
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
