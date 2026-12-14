// Example data, created only when the person asks for it ("Probar con datos de ejemplo").
import type { Account, Budget, Goal, Recurring, Rule, Settings, Tx } from './types'
import { defaultCategories, PRICE_SCALE } from './defaults'
import { addDays, addMonths, parseISO, toISO, type ISODate } from '../lib/dates'
import { nextAfter } from '../engine/recurring'

function rng(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface DemoSet {
  settings: Settings
  accounts: Account[]
  txs: Tx[]
  recurring: Recurring[]
  goals: Goal[]
  budgets: Budget[]
  rules: Rule[]
  categories: ReturnType<typeof defaultCategories>
}

export function buildDemo(base: Settings, today: ISODate): DemoSet {
  const scale = PRICE_SCALE[base.baseCurrency] ?? 1
  const m = (v: number) => (scale >= 1 ? Math.round(v * scale) * 100 : Math.round(v * scale * 100))
  const r = rng(20261213)
  const between = (a: number, b: number) => a + (b - a) * r()
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]
  const t0 = parseISO(today)
  const start = toISO(new Date(t0.getFullYear(), t0.getMonth() - 6, 1, 12))
  const cur = base.baseCurrency

  const acc = (id: string, name: string, type: Account['type'], opening: number, color: Account['color'], icon: string, liquid: boolean, extra: Partial<Account> = {}): Account => ({
    id,
    name,
    type,
    currency: cur,
    opening,
    openingDate: start,
    color,
    icon,
    liquid,
    order: 0,
    createdAt: 0,
    ...extra,
  })
  const accounts: Account[] = [
    acc('demo-nomina', 'Cuenta nómina', 'checking', m(26_000), 'blue', 'Landmark', true),
    acc('demo-efectivo', 'Efectivo', 'cash', m(1_200), 'green', 'Banknote', true),
    acc('demo-ahorro', 'Ahorro', 'savings', m(32_000), 'teal', 'PiggyBank', false),
    acc('demo-tdc', 'Tarjeta de crédito', 'credit', -m(6_800), 'orange', 'CreditCard', false, { creditLimit: m(45_000), apr: 42, minPayment: m(1_200), dueDay: 18 }),
    acc('demo-inversion', 'Inversión', 'investment', m(25_000), 'sky', 'TrendingUp', false),
  ].map((a, i) => ({ ...a, order: i }))

  const txs: Tx[] = []
  let n = 0
  // Running balances, so the example stays believable: the card is paid in full and
  // the checking account never dips below zero.
  const bal = new Map(accounts.map((a) => [a.id, a.opening]))
  const move = (id: string, v: number) => bal.set(id, (bal.get(id) ?? 0) + v)
  const add = (date: ISODate, amount: number, type: Tx['type'], accountId: string, payee: string, categoryId?: string, extra: Partial<Tx> = {}) => {
    if (date > today) return
    n++
    txs.push({ id: `demo-${n}`, date, amount, type, accountId, payee, categoryId, source: 'demo', createdAt: n, ...extra })
    if (type === 'income') move(accountId, amount)
    else if (type === 'expense') move(accountId, -amount)
    else if (type === 'transfer' && extra.toAccountId) {
      move(accountId, -amount)
      move(extra.toAccountId, amount)
    }
  }

  // Recurring items, posted from start to today in date order with everything else.
  const recur: Recurring[] = []
  const scheduled: { date: ISODate; run: () => void }[] = []
  const rec = (id: string, name: string, type: Recurring['type'], amount: number, accountId: string, categoryId: string, freq: Recurring['freq'], first: ISODate, subscription: boolean, opts: { leaveDue?: boolean; history?: { date: ISODate; amount: number }[]; trialEnds?: ISODate } = {}) => {
    const hist = opts.history ?? []
    const priceAt = (d: ISODate) => [...hist].reverse().find((h) => h.date <= d)?.amount ?? amount
    const dates: ISODate[] = []
    for (let d = first; d <= today; d = nextAfter(d, freq)) dates.push(d)
    let nextDate = dates.length ? nextAfter(dates[dates.length - 1], freq) : first
    if (opts.leaveDue && dates.length) nextDate = dates.pop() as ISODate
    for (const d of dates) scheduled.push({ date: d, run: () => add(d, priceAt(d), type, accountId, name, categoryId, { recurringId: id }) })
    recur.push({
      id,
      name,
      type,
      amount,
      accountId,
      categoryId,
      freq,
      nextDate,
      subscription,
      trialEnds: opts.trialEnds,
      history: hist.length ? hist : [{ date: first, amount }],
      active: true,
      remindDays: 2,
      createdAt: 0,
    })
  }
  const monthDay = (day: number) => {
    const d = parseISO(start)
    return toISO(new Date(d.getFullYear(), d.getMonth(), day, 12))
  }
  const firstSemi = monthDay(15)
  rec('demo-r-salario', 'Nómina', 'income', m(18_500), 'demo-nomina', 'salario', 'semimonthly', firstSemi, false)
  rec('demo-r-renta', 'Renta', 'expense', m(9_500), 'demo-nomina', 'vivienda', 'monthly', monthDay(1), false)
  rec('demo-r-internet', 'izzi', 'expense', m(549), 'demo-tdc', 'servicios', 'monthly', monthDay(8), false, { leaveDue: true })
  rec('demo-r-telcel', 'Telcel', 'expense', m(399), 'demo-tdc', 'servicios', 'monthly', monthDay(12), false)
  rec('demo-r-cfe', 'CFE', 'expense', m(640), 'demo-nomina', 'servicios', 'bimonthly', addMonths(monthDay(20), 1), false)
  rec('demo-r-netflix', 'Netflix', 'expense', m(299), 'demo-tdc', 'suscripciones', 'monthly', monthDay(5), true)
  const spotifyUp = addMonths(monthDay(18), 3)
  rec('demo-r-spotify', 'Spotify', 'expense', m(129), 'demo-tdc', 'suscripciones', 'monthly', monthDay(18), true, {
    history: [
      { date: monthDay(18), amount: m(115) },
      { date: spotifyUp, amount: m(129) },
    ],
  })
  rec('demo-r-icloud', 'iCloud+', 'expense', m(49), 'demo-tdc', 'suscripciones', 'monthly', monthDay(20), true)
  rec('demo-r-gym', 'Smart Fit', 'expense', m(549), 'demo-nomina', 'cuidado', 'monthly', monthDay(3), true)
  rec('demo-r-seguro', 'Seguro del auto', 'expense', m(7_800), 'demo-nomina', 'seguros', 'yearly', addMonths(monthDay(26), 1), false)
  recur.push({
    id: 'demo-r-max',
    name: 'Max',
    type: 'expense',
    amount: m(149),
    accountId: 'demo-tdc',
    categoryId: 'suscripciones',
    freq: 'monthly',
    nextDate: addDays(today, 3),
    subscription: true,
    trialEnds: addDays(today, 3),
    history: [{ date: addDays(today, 3), amount: m(149) }],
    active: true,
    remindDays: 2,
    createdAt: 0,
  })

  // A repeating charge that is not tracked yet, so detection has something to find.
  for (let d = monthDay(22); d <= today; d = addMonths(d, 1)) {
    const day = d
    scheduled.push({ date: day, run: () => add(day, m(159), 'expense', 'demo-tdc', 'Disney+', 'suscripciones') })
  }
  scheduled.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  let next = 0

  // Day-to-day spending.
  for (let d = start; d <= today; d = addDays(d, 1)) {
    while (next < scheduled.length && scheduled[next].date <= d) scheduled[next++].run()
    const free = () => (bal.get('demo-nomina') ?? 0) - m(2_000)
    // Cash only pays when there is cash in the wallet.
    const cashOr = (id: string, alt: string) => (id === 'demo-efectivo' && (bal.get('demo-efectivo') ?? 0) < m(250) ? alt : id)
    const dt = parseISO(d)
    const dow = dt.getDay()
    const isDec = d.slice(0, 7) === today.slice(0, 7)
    if (d === today) {
      add(d, m(72), 'expense', cashOr('demo-efectivo', 'demo-tdc'), 'Café de la esquina', 'cafe')
      continue
    }
    if (dow === 6) add(d, m(between(1_100, 1_900)), 'expense', pick(['demo-tdc', 'demo-nomina']), pick(['Walmart', 'Soriana', 'Chedraui', 'La Comer']), 'super')
    if (r() < 0.38) add(d, m(between(45, 160)), 'expense', cashOr(pick(['demo-efectivo', 'demo-nomina']), 'demo-nomina'), 'OXXO', 'super')
    if (r() < (isDec ? 0.2 : 0.13)) add(d, m(between(280, 750)), 'expense', 'demo-tdc', pick(['La Casa de Toño', 'Sushi Roll', 'El Califa', 'Tacos Orinoco', 'Vips']), 'restaurantes')
    if (r() < 0.1) add(d, m(between(190, 380)), 'expense', 'demo-tdc', pick(['Rappi', 'Uber Eats', 'DiDi Food']), 'restaurantes')
    if (r() < 0.27) add(d, m(between(68, 125)), 'expense', cashOr(pick(['demo-tdc', 'demo-efectivo']), 'demo-tdc'), pick(['Starbucks', 'Cielito Querido', 'Café de la esquina']), 'cafe')
    if (r() < 0.33) add(d, m(between(65, 190)), 'expense', 'demo-tdc', pick(['Uber', 'DiDi', 'Uber']), 'transporte')
    if (dt.getDate() === 9 || dt.getDate() === 24) add(d, m(between(650, 900)), 'expense', 'demo-nomina', 'Pemex', 'transporte')
    if (r() < 0.06) add(d, m(between(250, 1_600)), 'expense', 'demo-tdc', pick(['Amazon', 'Mercado Libre']), 'compras')
    if (dt.getDate() === 11 && dt.getMonth() % 2 === 0) add(d, m(between(900, 2_500)), 'expense', 'demo-tdc', 'Liverpool', 'compras')
    if (dt.getDate() === 14) add(d, m(between(180, 650)), 'expense', 'demo-nomina', 'Farmacias Guadalajara', 'salud')
    if (dt.getDate() === 19) add(d, m(between(220, 380)), 'expense', 'demo-tdc', 'Cinépolis', 'ocio')
    if (dt.getDate() === 27) add(d, m(between(400, 800)), 'expense', 'demo-tdc', 'Bar La Cervecería', 'ocio')
    if (dt.getDate() === 6) add(d, m(between(600, 950)), 'expense', 'demo-nomina', 'Petco', 'mascotas')
    if (isDec && dt.getDate() >= 6 && r() < 0.25) add(d, m(between(350, 1_200)), 'expense', 'demo-tdc', pick(['Liverpool', 'Amazon', 'Sanborns']), 'regalos')
    if (dt.getDate() === 28) add(d, m(between(120, 190)), 'income', 'demo-inversion', 'Rendimientos', 'inversiones')
    if (dt.getDate() === 16 && free() > m(3_000)) {
      add(d, m(3_000), 'transfer', 'demo-nomina', 'Ahorro mensual', undefined, { toAccountId: 'demo-ahorro' })
    }
    if (dt.getDate() === 18) {
      // Pay the whole statement when the account allows it, else as much as it can.
      const owed = Math.max(0, -(bal.get('demo-tdc') ?? 0))
      const pay = Math.min(owed, Math.max(0, free()))
      if (pay > 0) add(d, pay, 'transfer', 'demo-nomina', 'Pago de tarjeta', undefined, { toAccountId: 'demo-tdc' })
    }
    if ((dt.getDate() === 2 || dt.getDate() === 17) && (bal.get('demo-efectivo') ?? 0) < m(800) && free() > m(1_500)) add(d, m(between(1_000, 1_500)), 'transfer', 'demo-nomina', 'Retiro en cajero', undefined, { toAccountId: 'demo-efectivo' })
  }

  const contributions = (amount: number, day: number, from: ISODate, initial = 0) => {
    const out: Goal['contributions'] = []
    let i = 0
    if (initial) out.push({ id: `c${i++}`, date: start, amount: initial })
    for (let d = from; d <= today; d = addMonths(d, 1, day)) out.push({ id: `c${i++}`, date: d, amount })
    return out
  }
  const goals: Goal[] = [
    {
      id: 'demo-g-fondo',
      name: 'Fondo de emergencia',
      kind: 'emergency',
      target: m(90_000),
      monthly: m(2_000),
      icon: 'Umbrella',
      color: 'blue',
      contributions: contributions(m(2_000), 16, monthDay(16), m(26_000)),
      accountId: 'demo-ahorro',
      order: 0,
      createdAt: 0,
    },
    {
      id: 'demo-g-viaje',
      name: 'Viaje a Oaxaca',
      kind: 'travel',
      target: m(18_000),
      targetDate: toISO(new Date(t0.getFullYear() + 1, 5, 15, 12)),
      icon: 'Plane',
      color: 'orange',
      contributions: contributions(m(1_000), 16, addMonths(monthDay(16), 2), m(2_500)),
      accountId: 'demo-ahorro',
      order: 1,
      createdAt: 0,
    },
    {
      id: 'demo-g-laptop',
      name: 'Laptop nueva',
      kind: 'purchase',
      target: m(28_000),
      icon: 'Laptop',
      color: 'teal',
      contributions: [{ id: 'c0', date: addMonths(monthDay(10), 4), amount: m(3_000) }],
      order: 2,
      createdAt: 0,
    },
  ]

  const b = (categoryId: string, amount: number, rollover = false): Budget => ({ categoryId, amount: m(amount), rollover })
  const budgets: Budget[] = [
    b('vivienda', 9_500),
    b('servicios', 1_700),
    b('suscripciones', 1_200),
    b('super', 6_500),
    b('restaurantes', 2_800),
    b('cafe', 900),
    b('transporte', 3_600),
    b('compras', 2_500),
    b('salud', 800, true),
    b('ocio', 1_200),
    b('cuidado', 900),
    b('mascotas', 900),
    b('regalos', 1_500, true),
    b('viajes', 1_000, true),
    b('seguros', 650, true),
  ]

  const settings: Settings = {
    ...base,
    onboarded: true,
    demo: true,
    method: 'flex',
    flexBudget: m(19_000),
    buffer: m(2_000),
  }
  const rules: Rule[] = [{ id: 'demo-rule-oxxo', match: 'oxxo', categoryId: 'super', createdAt: 0 }]
  return { settings, accounts, txs, recurring: recur, goals, budgets, rules, categories: defaultCategories() }
}
