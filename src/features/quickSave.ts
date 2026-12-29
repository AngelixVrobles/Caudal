import type { AppData, Settings, TxSource } from '../data/types'
import { store } from '../data/store'
import { feeWords } from '../engine/clients'
import { planEntries, type Entry, type Plan } from '../engine/entries'
import { isOpen } from '../engine/owed'
import type { ISODate } from '../lib/dates'
import { fmtMoney } from '../lib/money'
import { toast } from '../ui/toast'

function said(plan: Plan, n: number, money: (cents: number) => string): string {
  if (n > 1) return plan.made.length || plan.paid.length ? `${n} anotaciones guardadas` : `${n} movimientos guardados`
  const [debt] = plan.made
  if (debt) return `Anotado: ${debt.person} te debe ${money(debt.amount)}`
  const [pay] = plan.paid
  if (pay) {
    const months = feeWords(pay.fees.filter((r) => !isOpen(r)))
    if (pay.left > 0) return `${months ? `${pay.person} pagó ${months}. Le` : `Pago anotado. A ${pay.person} le`} quedan ${money(pay.left)} por pagar`
    return months ? `¡Listo! ${pay.person} pagó ${months}` : `¡Listo! ${pay.person} ya te pagó todo`
  }
  return 'Movimiento guardado'
}

/** Saves what the quick entry understood, all at once: movements, new debts and payments of old ones. One tap undoes it. */
export function saveEntries(data: AppData, s: Settings, today: ISODate, entries: Entry[], source: TxSource) {
  const plan = planEntries(data, s, today, entries, source)
  store.bulk(plan.save)
  toast(
    said(plan, entries.length, (c) => fmtMoney(c, s.baseCurrency, s.locale)),
    { action: { label: 'Deshacer', run: () => store.bulk(plan.undo) } },
  )
}
