// Debt payoff (avalanche vs snowball) and the "¿Me alcanza?" purchase simulator.
import type { Ctx, Forecast, SafeToSpend, Worth } from './finance'
import { averages, goalMonthly, goalSaved } from './finance'
import { addMonths, type ISODate } from '../lib/dates'

export interface DebtIn {
  id: string
  name: string
  balance: number
  apr: number
  min: number
}

export interface PayoffResult {
  feasible: boolean
  months: number
  interest: number
  order: { id: string; name: string; month: number }[]
  totals: number[]
}

export function payoff(debts: DebtIn[], extra: number, strategy: 'avalanche' | 'snowball'): PayoffResult {
  const ds = debts.filter((d) => d.balance > 0).map((d) => ({ ...d, bal: d.balance, done: 0 }))
  const order = [...ds].sort((a, b) => (strategy === 'avalanche' ? b.apr - a.apr || a.bal - b.bal : a.bal - b.bal || b.apr - a.apr))
  const budget = ds.reduce((s, d) => s + d.min, 0) + extra
  let interest = 0
  let month = 0
  const totals: number[] = [ds.reduce((s, d) => s + d.bal, 0)]
  while (ds.some((d) => d.bal > 0) && month < 600) {
    month++
    let pool = budget
    for (const d of ds) {
      if (d.bal <= 0) continue
      const i = Math.round((d.bal * d.apr) / 100 / 12)
      d.bal += i
      interest += i
    }
    for (const d of ds) {
      if (d.bal <= 0) continue
      const pay = Math.min(d.min, d.bal, pool)
      d.bal -= pay
      pool -= pay
    }
    for (const d of order) {
      if (pool <= 0) break
      if (d.bal <= 0) continue
      const pay = Math.min(d.bal, pool)
      d.bal -= pay
      pool -= pay
    }
    for (const d of ds) if (d.bal <= 0 && !d.done) d.done = month
    totals.push(ds.reduce((s, d) => s + Math.max(0, d.bal), 0))
    if (month > 3 && totals[month] >= totals[month - 3]) return { feasible: false, months: Infinity, interest, order: [], totals }
  }
  return {
    feasible: month < 600,
    months: month,
    interest,
    order: [...ds].sort((a, b) => a.done - b.done).map((d) => ({ id: d.id, name: d.name, month: d.done })),
    totals,
  }
}

// --- Purchase simulator -------------------------------------------------------------

/** De contado, en cuotas sin intereses, o a crédito con tasa anual. */
export type PayMode = 'cash' | 'installments' | 'credit'

export interface SimInput {
  price: number
  mode: PayMode
  months: number
  apr: number
}

export interface SimResult {
  verdict: 'yes' | 'tight' | 'no'
  monthly: number
  totalCost: number
  interestCost: number
  leftAfter: number
  minAfter: number
  emergencyMonthsAfter: number | null
  goalDelay: { name: string; months: number } | null
  saveMonths: number | null
  monthlySavingNeeded: number
  reasons: string[]
  endDate: ISODate
}

export function simulate(ctx: Ctx, sts: SafeToSpend, fc: Forecast, w: Worth, input: SimInput): SimResult {
  const n = input.mode === 'cash' ? 1 : Math.max(1, input.months)
  let monthly = input.price
  let totalCost = input.price
  if (input.mode === 'installments') {
    monthly = Math.ceil(input.price / n)
  } else if (input.mode === 'credit') {
    const r = input.apr / 100 / 12
    monthly = r > 0 ? Math.ceil((input.price * r) / (1 - (1 + r) ** -n)) : Math.ceil(input.price / n)
    totalCost = monthly * n
  }
  const hitNow = input.mode === 'cash' ? input.price : monthly
  const leftAfter = sts.leftPeriod - hitNow
  const minAfter = fc.min.value - hitNow
  const avg = averages(ctx, 3)
  const base = avg.needs || avg.ownExpense
  const emergencyMonthsAfter = base > 0 ? (w.reserves - (input.mode === 'cash' ? input.price : 0)) / base : null
  const reasons: string[] = []
  let verdict: SimResult['verdict'] = 'yes'
  if (minAfter < 0) {
    verdict = 'no'
    reasons.push('Tu saldo proyectado quedaría en negativo en los próximos 30 días.')
  } else if (leftAfter < 0) {
    verdict = 'tight'
    reasons.push('Te pasarías de lo que tienes para gastar en este periodo.')
  }
  if (minAfter >= 0 && minAfter < ctx.s.buffer) {
    if (verdict === 'yes') verdict = 'tight'
    reasons.push('Usarías parte de tu colchón de seguridad.')
  }
  if (input.mode !== 'cash' && avg.earned > 0 && monthly > avg.earned * 0.1) {
    if (verdict === 'yes') verdict = 'tight'
    reasons.push('La mensualidad sería más del 10% de tu ingreso mensual.')
  }
  if (emergencyMonthsAfter !== null && emergencyMonthsAfter < 1 && input.mode === 'cash') {
    if (verdict === 'yes') verdict = 'tight'
    reasons.push('Tu fondo de emergencia quedaría por debajo de un mes de gastos.')
  }
  if (input.mode === 'credit' && totalCost - input.price > 0) reasons.push('Pagarías intereses: el costo total sube.')
  if (verdict === 'yes') reasons.unshift('Cabe en tu plan y tus pagos programados siguen cubiertos.')

  let goalDelay: SimResult['goalDelay'] = null
  const g = ctx.data.goals.filter((x) => !x.archived && goalSaved(x) < x.target)[0]
  if (g) {
    const m = goalMonthly(g, ctx.today)
    if (m > 0) goalDelay = { name: g.name, months: Math.round((totalCost / m) * 10) / 10 }
  }
  const spare = Math.max(0, avg.income - avg.expense)
  const saveMonths = spare > 0 ? Math.ceil(input.price / spare) : null
  return {
    verdict,
    monthly,
    totalCost,
    interestCost: totalCost - input.price,
    leftAfter,
    minAfter,
    emergencyMonthsAfter,
    goalDelay,
    saveMonths,
    monthlySavingNeeded: Math.ceil(input.price / 6),
    reasons,
    endDate: addMonths(ctx.today, n),
  }
}
