import type { Ctx, Summary, BudgetLine, Forecast, Worth, SafeToSpend } from './finance'
import { averages, bizOf, goalMonthly, goalSaved, recurringBase, toBase } from './finance'
import { cardGroups, interestAhead, type CardState } from './cards'
import { detectRecurring, perYear, priceChanges, upcoming, type Detected } from './recurring'
import { isFee } from './clients'
import { debtors, dueOf, leftOf } from './owed'
import { addDays, diffDays, fmtDay, fmtOn, type ISODate } from '../lib/dates'
import { merchantKey } from '../lib/text'

export type Tone = 'good' | 'warn' | 'bad' | 'info'

export interface Insight {
  id: string
  tone: Tone
  icon: string
  title: string
  body: string
  /** Values the UI formats as money in the body, by placeholder: {a}, {b}. */
  money?: Record<string, number>
  /** Their currency, when it is not the base one: the same for all, or one for each placeholder. */
  currency?: string | Record<string, string>
  action?: { label: string; to: string }
  weight: number
}

export function buildInsights(
  ctx: Ctx,
  cur: Summary,
  lines: BudgetLine[],
  fc: Forecast,
  sts: SafeToSpend,
  detected: Detected[],
  cards: CardState[] = [],
): Insight[] {
  const out: Insight[] = cardInsights(ctx, cards)
  const { today } = ctx
  const pkey = ctx.period.key
  const cat = (id: string) => ctx.cat.get(id)?.name ?? 'Sin categoría'
  const currencyOf = (accountId: string | undefined) => (accountId ? ctx.acc.get(accountId)?.currency : undefined)

  if (fc.firstBelow && ctx.data.accounts.length) {
    out.push({
      id: `neg:${fc.firstBelow}`,
      tone: 'bad',
      icon: 'TriangleAlert',
      title: 'Tu saldo podría quedar en negativo',
      body: `Con tus pagos programados y tu ritmo de gasto, tus cuentas del día a día bajarían de cero hacia el ${fmtDay(fc.firstBelow, ctx.s.locale)}.`,
      action: { label: 'Ver proyección', to: 'reportes' },
      weight: 100,
    })
  }

  for (const l of lines.filter((x) => x.pace === 'over').slice(0, 2)) {
    out.push({
      id: `over:${l.cat.id}:${pkey}`,
      tone: 'bad',
      icon: 'CircleAlert',
      title: `Te pasaste en ${l.cat.name}`,
      body: 'Llevas {a} de {b} este periodo.',
      money: { a: l.spent, b: l.available },
      action: { label: 'Ajustar presupuesto', to: 'presupuesto' },
      weight: 90,
    })
  }
  for (const l of lines.filter((x) => x.pace === 'ahead').slice(0, 2)) {
    out.push({
      id: `pace:${l.cat.id}:${pkey}`,
      tone: 'warn',
      icon: 'Gauge',
      title: `${l.cat.name} va más rápido que el mes`,
      body: `Llevas ${Math.round(l.pct * 100)}% del presupuesto y ha pasado ${Math.round((l.expected / Math.max(1, l.available)) * 100)}% del periodo.`,
      action: { label: 'Ver presupuesto', to: 'presupuesto' },
      weight: 70,
    })
  }

  const avg = averages(ctx, 3)
  if (avg.months >= 2) {
    const elapsed = Math.max(0.2, (diffDays(today, ctx.period.start) + 1) / (diffDays(ctx.period.end, ctx.period.start) + 1))
    let best: { id: string; ratio: number; spent: number; avg: number } | null = null
    for (const [id, spent] of cur.byCat) {
      // A business's costs follow its own cycle (a new batch, a harvest): not a spending habit.
      if (bizOf(ctx, id)) continue
      const a = avg.byCat.get(id) ?? 0
      if (a < 20_000 || spent < a * 0.5) continue
      const ratio = spent / (a * Math.min(1, elapsed + 0.15))
      if (spent > a * 1.25 && (!best || ratio > best.ratio)) best = { id, ratio, spent, avg: a }
    }
    if (best) {
      out.push({
        id: `spike:${best.id}:${pkey}`,
        tone: 'warn',
        icon: 'TrendingUp',
        title: `Más gasto de lo normal en ${cat(best.id)}`,
        body: `Llevas {a}; tu promedio mensual es {b} (+${Math.round((best.spent / best.avg - 1) * 100)}%).`,
        money: { a: best.spent, b: best.avg },
        action: { label: 'Ver movimientos', to: 'movimientos' },
        weight: 60,
      })
    }
  }

  // Each payment is announced as many days before as they asked for.
  const soon = upcoming(ctx.data, today, 7).filter((u) => u.r.type === 'expense' && u.days <= u.r.remindDays)
  if (soon.length) {
    const one = soon.length === 1 ? soon[0] : undefined
    out.push({
      id: `bills:${today}`,
      tone: 'info',
      icon: 'CalendarClock',
      title: one ? `${one.r.name} se cobra ${fmtOn(one.date, ctx.s.locale, today)}` : `${soon.length} pagos se cobran en los próximos días`,
      body: one ? 'Son {a}. Ya cuentan en tu disponible.' : 'Suman {a}. Ya cuentan en tu disponible.',
      money: { a: one ? one.r.amount : soon.reduce((s, u) => s + recurringBase(ctx, u.r), 0) },
      currency: one && currencyOf(one.r.accountId),
      action: { label: 'Ver recurrentes', to: 'recurrentes' },
      weight: 40,
    })
  }

  for (const pc of priceChanges(ctx.data, today).slice(0, 2)) {
    out.push({
      id: `price:${pc.r.id}:${pc.date}`,
      tone: 'warn',
      icon: 'BadgePercent',
      title: `${pc.r.name} subió de precio`,
      body: `Pasó de {a} a {b} (+${Math.round(pc.pct * 100)}%). Son {c} más al año.`,
      money: { a: pc.from, b: pc.to, c: perYear(pc.r, pc.to - pc.from) },
      currency: currencyOf(pc.r.accountId),
      action: { label: 'Revisar suscripción', to: 'recurrentes' },
      weight: 55,
    })
  }

  for (const r of ctx.data.recurring) {
    if (r.trialEnds && r.active) {
      const d = diffDays(r.trialEnds, today)
      if (d >= 0 && d <= 5) {
        out.push({
          id: `trial:${r.id}:${r.trialEnds}`,
          tone: 'warn',
          icon: 'Hourglass',
          title: `La prueba de ${r.name} termina ${d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`}`,
          body: 'Si no la vas a usar, cancélala antes de que te cobren {a}.',
          money: { a: r.amount },
          currency: currencyOf(r.accountId),
          action: { label: 'Ver recurrentes', to: 'recurrentes' },
          weight: 80,
        })
      }
    }
  }

  if (detected.length) {
    const d = detected[0]
    out.push({
      id: `detect:${d.key}`,
      tone: 'info',
      icon: 'Repeat',
      title: detected.length === 1 ? `Parece que ${d.name} se repite` : `Encontramos ${detected.length} cargos que se repiten`,
      body: detected.length === 1 ? 'Lo vimos {n} veces por {a}. Agrégalo a recurrentes para verlo venir.'.replace('{n}', String(d.count)) : 'Agrégalos a recurrentes para descontarlos de tu disponible y ver cuándo llegan.',
      money: { a: d.amount },
      currency: currencyOf(d.accountId),
      action: { label: 'Revisar', to: 'recurrentes' },
      weight: 50,
    })
  }

  // Duplicate charges in the last 30 days
  const since = addDays(today, -30)
  const seen = new Map<string, ISODate>()
  for (const t of ctx.data.txs) {
    if (t.date < since) break
    if (t.type !== 'expense' || t.recurringId) continue
    const k = `${merchantKey(t.payee)}|${t.amount}|${t.accountId}`
    const prev = seen.get(k)
    if (prev && Math.abs(diffDays(prev, t.date)) <= 1 && merchantKey(t.payee)) {
      out.push({
        id: `dup:${t.id}`,
        tone: 'warn',
        icon: 'Copy',
        title: `¿Cargo duplicado en ${t.payee}?`,
        body: 'Hay dos cargos de {a} casi el mismo día. Revisa si es un error.',
        money: { a: t.amount },
        currency: currencyOf(t.accountId),
        action: { label: 'Ver movimientos', to: 'movimientos' },
        weight: 65,
      })
      break
    }
    seen.set(k, t.date)
  }

  const uncategorized = ctx.data.txs.filter((t) => t.date >= ctx.period.start && t.type === 'expense' && !t.categoryId && !t.splits?.length).length
  if (uncategorized >= 3) {
    out.push({
      id: `uncat:${pkey}:${uncategorized}`,
      tone: 'info',
      icon: 'Tags',
      title: `${uncategorized} movimientos sin categoría`,
      body: 'Categorízalos para que tu presupuesto y tus reportes sean exactos.',
      action: { label: 'Categorizar', to: 'movimientos' },
      weight: 30,
    })
  }

  for (const g of ctx.data.goals) {
    if (g.archived || !g.targetDate) continue
    const saved = goalSaved(g)
    if (saved >= g.target) continue
    const need = goalMonthly(g, today)
    const thisPeriod = g.contributions.filter((c) => c.date >= ctx.period.start).reduce((s, c) => s + c.amount, 0)
    const elapsed = (diffDays(today, ctx.period.start) + 1) / (diffDays(ctx.period.end, ctx.period.start) + 1)
    if (need > 0 && elapsed > 0.6 && thisPeriod < need * 0.5) {
      out.push({
        id: `goal:${g.id}:${pkey}`,
        tone: 'info',
        icon: 'Target',
        title: `Tu meta ${g.name} va atrasada este mes`,
        body: 'Necesita {a} en este periodo y llevas {b}.',
        money: { a: need, b: thisPeriod },
        action: { label: 'Aportar', to: 'metas' },
        weight: 45,
      })
      break
    }
  }

  const earned = cur.income - cur.bizExpense
  if (earned > 0 && sts.daysLeft <= 7) {
    const rate = cur.net / earned
    if (rate >= 0.2)
      out.push({
        id: `save:${pkey}`,
        tone: 'good',
        icon: 'PiggyBank',
        title: `Vas ahorrando ${Math.round(rate * 100)}% de tu ingreso`,
        body: 'Estás por encima del 20% recomendado. Mueve lo que sobre a una meta.',
        action: { label: 'Ir a metas', to: 'metas' },
        weight: 35,
      })
  }

  // Someone said they would pay you by now, or today. The clients' months have their own card.
  const fee = isFee(ctx.data.clients)
  const owing = debtors(ctx.data.receivables.filter((r) => !fee(r)), today)
  const late = owing.filter((d) => d.overdue > 0)
  const dueToday = owing.filter((d) => d.items.some((r) => dueOf(r, today).state === 'today'))
  if (late.length) {
    const ids = late.flatMap((d) => d.items.filter((r) => dueOf(r, today).state === 'overdue').map((r) => r.id)).sort()
    out.push({
      id: `owed-late:${ids.join(',')}`,
      tone: 'warn',
      icon: 'HandCoins',
      title: late.length === 1 ? `${late[0].person} ya debía pagarte` : `${late.length} personas ya debían pagarte`,
      body: 'Suman {a} que ya pasaron la fecha. Un recordatorio a tiempo ayuda.',
      money: { a: late.reduce((s, d) => s + d.overdue, 0) },
      action: { label: 'Ver quién te debe', to: 'medeben' },
      weight: 75,
    })
  } else if (dueToday.length) {
    const items = dueToday.flatMap((d) => d.items.filter((r) => dueOf(r, today).state === 'today'))
    out.push({
      id: `owed-today:${items.map((r) => r.id).sort().join(',')}`,
      tone: 'info',
      icon: 'HandCoins',
      title: dueToday.length === 1 ? `Hoy ${dueToday[0].person} quedó en pagarte` : `Hoy ${dueToday.length} personas quedaron en pagarte`,
      body: 'Son {a}. Cuando te pague, anótalo en Me deben.',
      money: { a: items.reduce((s, r) => s + leftOf(r), 0) },
      action: { label: 'Ver quién te debe', to: 'medeben' },
      weight: 66,
    })
  }

  const dismissed = ctx.s.dismissed ?? {}
  return out.filter((i) => !dismissed[i.id]).sort((a, b) => b.weight - a.weight)
}

/** What the cards ask for: a payment near or missed, interest running, a statement about to close, little credit left. */
function cardInsights(ctx: Ctx, cards: CardState[]): Insight[] {
  const out: Insight[] = []
  const { today } = ctx
  const on = (d: ISODate) => fmtOn(d, ctx.s.locale, today)
  const add = (kind: string, c: CardState, key: string, i: Pick<Insight, 'tone' | 'title' | 'body' | 'money' | 'currency' | 'weight'> & { label: string; icon?: string }) =>
    out.push({ id: `card-${kind}:${c.account.id}:${key}`, icon: i.icon ?? 'CreditCard', tone: i.tone, title: i.title, body: i.body, money: i.money, currency: i.currency ?? c.currency, weight: i.weight, action: { label: i.label, to: 'tarjetas' } })
  // One notice for each card to pay, with its pesos and its dollars together.
  for (const g of cardGroups(ctx, cards)) {
    const c = g.first
    const { name } = g.main.account
    if (!c.due || (c.status !== 'late' && c.status !== 'today' && c.status !== 'soon')) continue
    const sides = g.sides.filter((s) => s.status === c.status).slice(0, 2)
    const money: Record<string, number> = {}
    const currency: Record<string, string> = {}
    const say = (of: (s: CardState) => number) =>
      sides
        .filter((s) => of(s) > 0)
        .map((s) => {
          const k = String.fromCharCode(97 + Object.keys(money).length)
          money[k] = of(s)
          currency[k] = s.currency
          return `{${k}}`
        })
        .join(' y ')
    const min = sides.some((s) => s.minLeft > 0)
    if (c.status === 'late')
      add('late', c, c.due, {
        tone: 'bad',
        title: `${name} venció ${on(c.due)}`,
        body: `No hay un pago anotado que cubra el mínimo; faltan ${say((s) => s.minLeft)}. Si ya la pagaste, anótalo. Si no, cada día suma mora.`,
        money,
        currency,
        weight: 96,
        label: 'Anotar pago',
      })
    else
      add(c.status, c, c.due, {
        tone: c.status === 'today' ? 'bad' : 'warn',
        title: c.status === 'today' ? `Hoy vence ${name}` : `${name} vence ${on(c.due)}`,
        body: min ? `Paga ${say((s) => s.left)} para no generar intereses. El mínimo es ${say((s) => s.minLeft)}.` : `El mínimo ya está cubierto. Paga ${say((s) => s.left)} más para no generar intereses.`,
        money,
        currency,
        weight: c.status === 'today' ? 94 : 85,
        label: 'Anotar pago',
      })
  }
  for (const c of cards) {
    const { name } = c.account
    if (c.status === 'financed' && c.cut) {
      const cost = interestAhead(c)
      add('interest', c, c.cut, {
        tone: 'warn',
        icon: 'Percent',
        title: `${name} está generando intereses`,
        body: cost > 0 ? 'Quedaron {a} del último corte. Con tu tasa, el próximo traería cerca de {b} de intereses.' : 'Quedaron {a} del último corte. Mientras antes los pagues, menos intereses.',
        money: { a: c.left, b: cost },
        weight: 62,
        label: 'Ver tarjeta',
      })
    } else if (c.status === 'setup' && c.debt > 0 && !c.account.cardOf)
      add('setup', c, 'x', {
        tone: 'info',
        title: `¿Cuándo se paga ${name}?`,
        body: 'Con el día de corte y el de pago te avisamos a tiempo y te decimos cuánto pagar para no generar intereses.',
        weight: 48,
        label: 'Completar tarjeta',
      })
    if (c.nextCut && c.nextDue && !c.account.cardOf && diffDays(c.nextCut, today) <= 2)
      add('cut', c, c.nextCut, {
        tone: 'info',
        icon: 'CalendarClock',
        title: `${name} corta ${on(c.nextCut)}`,
        body: `Lo que compres antes se paga hasta el ${fmtDay(c.nextDue, ctx.s.locale)}. Si una compra puede esperar a que corte, tienes un mes más.`,
        weight: 33,
        label: 'Ver tarjeta',
      })
  }
  if (!ctx.data.accounts.some((a) => a.type === 'credit') && ctx.data.accounts.length)
    out.push({
      id: 'cards-start',
      tone: 'info',
      icon: 'CreditCard',
      title: '¿Usas tarjeta de crédito?',
      body: 'Agrégala en Tarjetas y te decimos cuánto pagar, hasta qué día y cómo no dar intereses.',
      weight: 44,
      action: { label: 'Agregar tarjeta', to: 'tarjetas' },
    })
  for (const g of cardGroups(ctx, cards)) {
    if (g.limit === null || g.free === null) continue
    const usage = g.used / g.limit
    if (usage < 0.8) continue
    const over = g.free < 0
    add('limit', g.main, ctx.period.key, {
      tone: over ? 'bad' : 'warn',
      icon: 'Gauge',
      title: over ? `${g.main.account.name} pasó su límite` : `Te queda poco en ${g.main.account.name}`,
      body: over ? 'Estás {a} por encima. El banco puede cobrarte sobregiro.' : `Usas el ${Math.round(usage * 100)}% del límite: te quedan {a}.`,
      money: { a: Math.abs(g.free) },
      weight: over ? 88 : 58,
      label: 'Ver tarjeta',
    })
  }
  return out
}

// --- Financial health -------------------------------------------------------------

export interface HealthPart {
  key: string
  label: string
  score: number
  weight: number
  detail: string
  tip: string
}

export interface Health {
  score: number
  label: string
  tone: Tone
  parts: HealthPart[]
  enoughData: boolean
}

const clamp = (x: number) => Math.max(0, Math.min(1, x))

export function health(ctx: Ctx, w: Worth, lines: BudgetLine[], fc: Forecast, cards: CardState[] = []): Health {
  const avg = averages(ctx, 3)
  const parts: HealthPart[] = []
  // A business's sales are not what the person earns: its costs come off first.
  const rate = avg.earned > 0 ? (avg.income - avg.expense) / avg.earned : 0
  parts.push({
    key: 'savings',
    label: 'Tasa de ahorro',
    score: avg.earned > 0 ? clamp(rate / 0.2) : 0,
    weight: 25,
    detail: avg.earned > 0 ? `${Math.round(rate * 100)}% de tu ingreso (promedio de ${avg.months} ${avg.months === 1 ? 'mes' : 'meses'})` : 'Aún no hay ingresos registrados',
    tip: 'Apunta a ahorrar al menos 20% de lo que ganas.',
  })
  const months = avg.needs > 0 ? w.reserves / avg.needs : avg.ownExpense > 0 ? w.reserves / avg.ownExpense : 0
  parts.push({
    key: 'emergency',
    label: 'Fondo de emergencia',
    score: clamp(months / 3),
    weight: 25,
    detail: avg.ownExpense > 0 ? `Cubres ${months.toFixed(1)} meses de gastos esenciales` : 'Falta historial de gastos',
    tip: 'Junta de 3 a 6 meses de gastos esenciales en una cuenta aparte.',
  })
  const util = w.credit.limit > 0 ? w.credit.used / w.credit.limit : 0
  parts.push({
    key: 'credit',
    label: 'Uso de crédito',
    score: w.credit.limit === 0 ? 1 : util <= 0.1 ? 1 : util <= 0.3 ? 0.8 : util <= 0.5 ? 0.5 : 0.2,
    weight: 15,
    detail: w.credit.limit > 0 ? `Usas ${Math.round(util * 100)}% de tu línea de crédito` : 'Sin tarjetas con límite registrado',
    tip: 'Mantén el uso de tus tarjetas por debajo del 30% de su límite.',
  })
  const budgeted = lines.filter((l) => l.budget > 0)
  const within = budgeted.filter((l) => l.pace !== 'over').length
  parts.push({
    key: 'budget',
    label: 'Presupuesto',
    score: budgeted.length ? within / budgeted.length : 0.4,
    weight: 15,
    detail: budgeted.length ? `${within} de ${budgeted.length} categorías dentro del límite` : 'Todavía no tienes presupuesto',
    tip: 'Ponle un límite a tus categorías de gasto variable.',
  })
  parts.push({
    key: 'forecast',
    label: 'Próximos 30 días',
    score: fc.min.value >= ctx.s.buffer ? 1 : fc.min.value >= 0 ? 0.6 : 0,
    weight: 10,
    detail: fc.min.value >= 0 ? 'Tus pagos están cubiertos' : 'Tu saldo podría quedar en negativo',
    tip: 'Programa tus pagos fijos para ver si el dinero alcanza.',
  })
  let minPay = cards.reduce((s, c) => s + toBase(ctx, c.min, c.currency), 0)
  for (const a of ctx.data.accounts) if (!a.archived && a.type === 'loan' && a.minPayment) minPay += toBase(ctx, a.minPayment, a.currency)
  const dti = avg.earned > 0 ? minPay / avg.earned : 0
  parts.push({
    key: 'debt',
    label: 'Carga de deuda',
    score: minPay === 0 ? 1 : dti < 0.15 ? 1 : dti < 0.36 ? 0.6 : 0.2,
    weight: 10,
    detail: minPay === 0 ? 'Sin pagos mínimos registrados' : `Tus pagos mínimos son ${Math.round(dti * 100)}% de tu ingreso`,
    tip: 'Que tus pagos de deuda no pasen del 36% de tu ingreso.',
  })
  const score = Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0))
  const label = score >= 80 ? 'Excelente' : score >= 60 ? 'Bien' : score >= 40 ? 'Mejorable' : 'Necesita atención'
  const tone: Tone = score >= 80 ? 'good' : score >= 60 ? 'info' : score >= 40 ? 'warn' : 'bad'
  return { score, label, tone, parts, enoughData: avg.months >= 1 || ctx.data.txs.length >= 20 }
}

export { detectRecurring }
