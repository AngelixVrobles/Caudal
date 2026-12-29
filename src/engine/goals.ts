import type { Contribution, Goal, Tx } from '../data/types'
import type { ISODate } from '../lib/dates'
import { mergeEntries } from '../lib/merge'
import { uid } from '../lib/text'

/** The name of the transfer that puts money in a goal, or takes it out. */
export const transferName = (g: Goal, out: boolean) => `${out ? 'Retiro' : 'Ahorro'}: ${g.name}`

/** Contributions from before they kept their transfer's id are told by their day, amount and name. */
const moves = (g: Goal, c: Contribution, t: Tx) =>
  c.txId ? c.txId === t.id : t.type === 'transfer' && t.date === c.date && t.amount === Math.abs(c.amount) && t.payee === transferName(g, c.amount < 0)

/** The transfer between accounts that a contribution made, if it made one. */
export const transferOf = (txs: Tx[], g: Goal, c: Contribution) => txs.find((t) => moves(g, c, t))

/** The goal with its older contributions tied to their transfers by id: to be done before it changes its name. */
export const withTransfers = (g: Goal, txs: Tx[]): Goal => ({
  ...g,
  contributions: g.contributions.map((c) => {
    const t = c.txId ? undefined : transferOf(txs, g, c)
    return t ? { ...c, txId: t.id } : c
  }),
})

/** How a movement belongs to a goal: it is the transfer of one of its contributions. */
export interface GoalLink {
  g: Goal
  c: Contribution
}

export function goalLink(goals: Goal[], t: Tx): GoalLink | undefined {
  if (t.type !== 'transfer') return
  for (const g of goals) {
    const c = g.contributions.find((x) => moves(g, x, t))
    if (c) return { g, c }
  }
}

/** A new contribution, or one put back after deleting it: with an id of its own, its old one stays deleted everywhere. */
export const withContribution = (g: Goal, c: Omit<Contribution, 'id' | 'at'>): Goal => ({ ...g, contributions: [...g.contributions, { ...c, id: uid(8), at: Date.now() }] })

export const withoutContribution = (g: Goal, id: string): Goal => ({ ...g, contributions: g.contributions.filter((c) => c.id !== id), dropped: [...(g.dropped ?? []), id] })

/**
 * The goal after the transfer of a contribution was changed by hand (`next`, its amount already in your main
 * currency) or deleted (`null`). The goal follows the movement, so the two never disagree.
 */
export function goalAfterTx({ g, c }: GoalLink, next: { txId: string; date: ISODate; base: number } | null): Goal {
  if (!next) return withoutContribution(g, c.id)
  const now: Contribution = { ...c, txId: next.txId, date: next.date, amount: c.amount < 0 ? -next.base : next.base, at: Date.now() }
  return { ...g, contributions: g.contributions.map((x) => (x.id === c.id ? now : x)) }
}

/** The same goal, changed on this device and on another before they synced: its own edits win, and the contributions of both stay. */
export function mergeGoal(remote: Goal, local: Goal): Goal {
  const { list, dropped } = mergeEntries({ list: remote.contributions, dropped: remote.dropped }, { list: local.contributions, dropped: local.dropped })
  const g: Goal = { ...local, contributions: list }
  if (dropped.length) g.dropped = dropped
  return g
}
