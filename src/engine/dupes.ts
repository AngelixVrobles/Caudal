import type { AppData } from '../data/types'
import { addDays, type ISODate } from '../lib/dates'
import { merchantKey, similar } from '../lib/text'

/** A transaction that probably already exists: same type and amount, within 3 days, same merchant. */
export function isDup(data: AppData, d: { date: ISODate; amount: number | null; payee: string; type: string }): boolean {
  if (!d.amount) return false
  const k = merchantKey(d.payee)
  const lo = addDays(d.date, -3)
  const hi = addDays(d.date, 3)
  return data.txs.some(
    (t) => t.type === d.type && t.amount === d.amount && t.date >= lo && t.date <= hi && (!k || merchantKey(t.payee) === k || similar(t.payee, d.payee) > 0.6),
  )
}
