import { CircleAlert, CircleCheck, Clock, Minus } from 'lucide-react'
import type { Client, FeeFreq, Receivable } from '../data/types'
import { store, useData, useSettings } from '../data/store'
import { openSheet, useDerived } from '../app/state'
import { Money, useMoney } from '../ui/Money'
import { toast } from '../ui/toast'
import { diffDays, fmtOn, type ISODate } from '../lib/dates'
import { feeAccount, feeState, feeWords, leftIn, notedFee, payFees, unpricedFee, type Paid } from '../engine/clients'
import { isOpen, undoOf } from '../engine/owed'

const PER: Record<FeeFreq, string> = { monthly: 'al mes', bimonthly: 'cada 2 meses', quarterly: 'cada 3 meses', semiannual: 'cada 6 meses', yearly: 'al año' }
/** "al mes", "cada 3 meses", after an amount. */
export const perWord = (freq: FeeFreq) => PER[freq]

/** "2 meses", or "2 cuotas" when each one is for several. */
export const countWord = (freq: FeeFreq, n: number) => (freq === 'monthly' ? `${n} ${n === 1 ? 'mes' : 'meses'}` : `${n} ${n === 1 ? 'cuota' : 'cuotas'}`)

/** A charge's amount as it was agreed: in dollars when the fee is in dollars. */
export function FeeMoney({ r, left, className, whole }: { r: Receivable; left?: boolean; className?: string; whole?: boolean }) {
  const s = useSettings()
  const currency = r.fee?.currency ?? s.baseCurrency
  const cents = left ? leftIn(r, currency, s) : (r.fee?.cents ?? r.amount)
  return <Money cents={cents} currency={currency} decimals={whole ? 'never' : 'auto'} className={className} />
}

const lastPaid = (r: Receivable) => r.payments.reduce<ISODate | undefined>((d, p) => (!d || p.date > d ? p.date : d), undefined)

/** Where a charge stands, in words: "Venció hace 3 días", "Se cobra hoy", "Pagó el 3 dic". */
export function useFeeSaid() {
  const { ctx, today } = useDerived()
  const loc = ctx.s.locale
  return (r: Receivable): string => {
    const st = feeState(r, today)
    const due = r.due ?? r.date
    if (st === 'late') {
      const d = diffDays(today, due)
      return d === 1 ? 'Venció ayer' : d <= 31 ? `Venció hace ${d} días` : `Venció ${fmtOn(due, loc, today)}`
    }
    if (st === 'today') return due === r.date ? 'Se cobra hoy' : 'Vence hoy'
    if (st === 'due') return `Vence ${fmtOn(due, loc, today)}`
    if (st === 'soon') return `Se cobra ${fmtOn(r.date, loc, today)}`
    if (st === 'skipped') return 'No se cobra'
    const at = lastPaid(r) ?? r.closedAt
    return at ? `Pagó ${fmtOn(at, loc, today)}` : 'Pagado'
  }
}

const STATE = {
  late: { cls: 'badge-warn', Icon: CircleAlert },
  today: { cls: 'badge-warn', Icon: Clock },
  due: { cls: '', Icon: Clock },
  soon: { cls: '', Icon: Clock },
  paid: { cls: 'badge-pos', Icon: CircleCheck },
  skipped: { cls: '', Icon: Minus },
} as const

export function FeeBadge({ r, text }: { r: Receivable; text?: string }) {
  const { today } = useDerived()
  const say = useFeeSaid()
  const st = STATE[feeState(r, today)]
  return (
    <span className={`badge ${st.cls}`}>
      <st.Icon size={12} aria-hidden="true" /> {text ?? say(r)}
    </span>
  )
}

/** Saves a payment of some charges, with a notice that takes it all back. */
export function savePaid(before: Receivable[], paid: Paid, text: string) {
  store.bulk({ txs: paid.txs, lists: paid.debts.map((item) => ({ kind: 'receivables' as const, item })) })
  toast(text, { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: paid.txs, ...undoOf(before, paid.debts) }) } })
}

/** A charge paid with one tap: whole, today, in the account where that client pays. When that is not clear, it asks. */
export function usePayFee() {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const s = ctx.s
  return (c: Client, r: Receivable) => {
    const acc = feeAccount(data, s, c)
    const currency = r.fee?.currency ?? s.baseCurrency
    // The first time nobody knows where clients pay. Paid in another currency, only they know at what rate. And an income
    // already written down may be this payment.
    if (!acc || acc.currency !== currency || unpricedFee(r.fee ?? {}, s) || !isOpen(r) || notedFee(data, s, c, r, today)) {
      openSheet({ kind: 'feePay', clientId: c.id, feeId: r.id })
      return
    }
    const amount = leftIn(r, currency, s)
    const paid = payFees(data, s, [r], { amount, accountId: acc.id, date: today })
    savePaid([r], paid, `${c.name} pagó ${feeWords(paid.debts)}: ${money(amount, { currency })} en ${acc.name}`)
  }
}

/** When what they owe is one charge, "Pagó" is one tap; with more, it opens the window to say which ones. */
export function PaidButton({ c, r, more, className = 'btn btn-soft btn-sm' }: { c: Client; r: Receivable; more?: boolean; className?: string }) {
  const pay = usePayFee()
  return (
    <button type="button" className={className} aria-label={`${c.name} pagó${more ? ': elige qué meses' : ` ${feeWords([r])}`}`} onClick={() => (more ? openSheet({ kind: 'feePay', clientId: c.id }) : pay(c, r))}>
      Pagó
    </button>
  )
}

