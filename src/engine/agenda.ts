// What is coming: scheduled payments and income, and what the cards ask for, on one list by date.
import type { Account, Recurring } from '../data/types'
import { addDays, diffDays, type ISODate } from '../lib/dates'
import type { CardDue } from './cards'
import { recurringBase, recurringCurrency, type Ctx } from './finance'
import { upcoming } from './recurring'

export interface Coming {
  id: string
  date: ISODate
  days: number
  name: string
  /** Money in, or out. */
  income: boolean
  /** Always positive, in its own currency, and the same in the base one. */
  amount: number
  currency: string
  base: number
  /** Where it comes from: a scheduled item, or a card that has to be paid. */
  r?: Recurring
  card?: Account
}

export function comingUp(ctx: Ctx, dues: CardDue[], days: number): Coming[] {
  const { today } = ctx
  const end = addDays(today, days)
  const out: Coming[] = upcoming(ctx.data, today, days).map((u) => ({
    id: `${u.r.id}-${u.date}`,
    date: u.date,
    days: u.days,
    name: u.r.name,
    income: u.r.type === 'income',
    amount: u.r.amount,
    currency: recurringCurrency(ctx, u.r),
    base: recurringBase(ctx, u.r),
    r: u.r,
  }))
  for (const d of dues) {
    const card = ctx.acc.get(d.accountId)
    if (card && d.date <= end) out.push({ id: `card-${d.accountId}-${d.date}`, date: d.date, days: diffDays(d.date, today), name: d.name, income: false, amount: d.own, currency: d.currency, base: d.amount, card })
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}
