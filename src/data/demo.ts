// Example data, created only when the person asks for it ("Probar con datos de ejemplo").
import type { Account, Budget, Business, Category, Client, Goal, Receivable, Recurring, Rule, Settings, Tx } from './types'
import { defaultCategories, PRICE_SCALE } from './defaults'
import { addDays, addMonths, parseISO, toISO, type ISODate } from '../lib/dates'
import { comingFees, withCharges } from '../engine/clients'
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
  categories: Category[]
  businesses: Business[]
  receivables: Receivable[]
  clients: Client[]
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
    acc('demo-nomina', 'Cuenta Popular', 'checking', m(68_000), 'blue', 'Landmark', true),
    acc('demo-efectivo', 'Efectivo', 'cash', m(3_000), 'green', 'Banknote', true),
    acc('demo-ahorro', 'Ahorro BHD', 'savings', m(75_000), 'teal', 'PiggyBank', false),
    acc('demo-tdc', 'Visa Banreservas', 'credit', -m(15_000), 'orange', 'CreditCard', false, { creditLimit: m(100_000), apr: 60, cutDay: 27, dueDay: 18, last4: '4821' }),
    acc('demo-inversion', 'Certificado APAP', 'investment', m(60_000), 'sky', 'TrendingUp', false),
    acc('demo-tdc2', 'Mastercard BHD', 'credit', 0, 'teal', 'CreditCard', false, { creditLimit: m(60_000), apr: 58, cutDay: 5, dueDay: 28, last4: '0937' }),
  ].map((a, i) => ({ ...a, order: i }))

  const txs: Tx[] = []
  let n = 0
  // Running balances, so the example stays believable: the card is paid in full and
  // the checking account never dips below zero.
  const bal = new Map(accounts.map((a) => [a.id, a.opening]))
  const move = (id: string, v: number) => bal.set(id, (bal.get(id) ?? 0) + v)
  const add = (date: ISODate, amount: number, type: Tx['type'], accountId: string, payee: string, categoryId?: string, extra: Partial<Tx> = {}): string | undefined => {
    if (date > today) return undefined
    n++
    const id = `demo-${n}`
    txs.push({ id, date, amount, type, accountId, payee, categoryId, source: 'demo', createdAt: n, ...extra })
    if (type === 'income' || type === 'adjust') move(accountId, amount)
    else if (type === 'expense') move(accountId, -amount)
    else if (type === 'transfer' && extra.toAccountId) {
      move(accountId, -amount)
      move(extra.toAccountId, amount)
    }
    return id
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
  rec('demo-r-salario', 'Nómina', 'income', m(45_000), 'demo-nomina', 'salario', 'semimonthly', firstSemi, false)
  rec('demo-r-alquiler', 'Alquiler', 'expense', m(22_000), 'demo-nomina', 'vivienda', 'monthly', monthDay(1), false)
  rec('demo-r-internet', 'Altice', 'expense', m(2_350), 'demo-tdc', 'servicios', 'monthly', monthDay(8), false, { leaveDue: true })
  rec('demo-r-claro', 'Claro', 'expense', m(1_450), 'demo-tdc', 'servicios', 'monthly', monthDay(12), false)
  rec('demo-r-luz', 'Edesur', 'expense', m(2_800), 'demo-nomina', 'servicios', 'monthly', monthDay(20), false)
  rec('demo-r-netflix', 'Netflix', 'expense', m(690), 'demo-tdc', 'suscripciones', 'monthly', monthDay(5), true)
  const spotifyUp = addMonths(monthDay(18), 3)
  rec('demo-r-spotify', 'Spotify', 'expense', m(350), 'demo-tdc', 'suscripciones', 'monthly', monthDay(18), true, {
    history: [
      { date: monthDay(18), amount: m(320) },
      { date: spotifyUp, amount: m(350) },
    ],
  })
  rec('demo-r-icloud', 'iCloud+', 'expense', m(75), 'demo-tdc', 'suscripciones', 'monthly', monthDay(20), true)
  rec('demo-r-gym', 'Gimnasio', 'expense', m(2_000), 'demo-nomina', 'cuidado', 'monthly', monthDay(3), true)
  rec('demo-r-seguro', 'Seguro del carro', 'expense', m(30_000), 'demo-nomina', 'seguros', 'yearly', addMonths(monthDay(26), 1), false)
  recur.push({
    id: 'demo-r-max',
    name: 'Max',
    type: 'expense',
    amount: m(380),
    accountId: 'demo-tdc',
    categoryId: 'suscripciones',
    freq: 'monthly',
    nextDate: addDays(today, 3),
    subscription: true,
    trialEnds: addDays(today, 3),
    history: [{ date: addDays(today, 3), amount: m(380) }],
    active: true,
    remindDays: 2,
    createdAt: 0,
  })

  // A repeating charge that is not tracked yet, so detection has something to find.
  for (let d = monthDay(22); d <= today; d = addMonths(d, 1)) {
    const day = d
    scheduled.push({ date: day, run: () => add(day, m(495), 'expense', 'demo-tdc', 'Disney+', 'suscripciones') })
  }

  // A second card, with a fridge bought in 12 payments and little else.
  const fridge = addMonths(monthDay(14), 2)
  scheduled.push({ date: fridge, run: () => add(fridge, m(27_600), 'expense', 'demo-tdc2', 'Nevera', 'compras', { months: 12 }) })
  for (let d = monthDay(21); d <= today; d = addMonths(d, 1)) {
    const day = d
    scheduled.push({ date: day, run: () => add(day, m(1_600), 'expense', 'demo-tdc2', 'Sunix', 'transporte') })
  }
  for (let d = addMonths(monthDay(17), 1); d <= today; d = addMonths(d, 1)) {
    const day = d
    // Its statement: last month's fuel, and one part of the fridge from the first cut after buying it.
    const asked = m(1_600) + (day > addDays(fridge, 21) ? m(2_300) : 0)
    scheduled.push({ date: day, run: () => add(day, asked, 'transfer', 'demo-nomina', 'Pago de Mastercard BHD', undefined, { toAccountId: 'demo-tdc2' }) })
  }

  // A small home bakery: orders on Fridays, supplies on Wednesdays, gas for the oven each month.
  // Its own random stream, so the rest of the example stays as it was.
  const rb = rng(5150)
  const bb = (a: number, b: number) => a + (b - a) * rb()
  const BIZ_IN = 'demo-c-rep-in'
  const BIZ_OUT = 'demo-c-rep-out'
  for (let d = addDays(start, 7); d <= today; d = addDays(d, 1)) {
    const day = d
    const dt = parseISO(day)
    if (dt.getDay() === 5 && rb() < 0.85) {
      const v = m(bb(1_800, 4_400))
      const to = rb() < 0.6 ? 'demo-efectivo' : 'demo-nomina'
      const what = ['Bizcocho de cumpleaños', 'Pedido de cupcakes', 'Bizcocho para baby shower', 'Dulces para fiesta'][Math.floor(rb() * 4)]
      scheduled.push({ date: day, run: () => add(day, v, 'income', to, what, BIZ_IN) })
    }
    if (dt.getDay() === 3 && rb() < 0.8) {
      const v = m(bb(800, 1_600))
      const what = ['Harina y azúcar', 'Huevos y mantequilla', 'Cajas y decoración'][Math.floor(rb() * 3)]
      scheduled.push({ date: day, run: () => add(day, v, 'expense', 'demo-nomina', what, BIZ_OUT) })
    }
    if (dt.getDate() === 4) scheduled.push({ date: day, run: () => add(day, m(650), 'expense', 'demo-nomina', 'Gas para el horno', BIZ_OUT) })
  }

  // People who owe you: a cake sold on credit with a deposit, a loan with one payment back,
  // a small order not paid yet, and one already settled.
  const ids: Record<string, string | undefined> = {}
  const at = (key: string, date: ISODate, run: () => string | undefined) => scheduled.push({ date, run: () => (ids[key] = run()) })
  const carmenDate = addDays(today, -9)
  const luisDate = addDays(today, -40)
  const luisBack = addDays(today, -19)
  const pedroDate = addDays(today, -58)
  const pedroPaid = addDays(today, -44)
  at('carmen', carmenDate, () => add(carmenDate, m(2_000), 'income', 'demo-efectivo', 'Doña Carmen', BIZ_IN, { note: 'Bizcocho para 30 personas' }))
  at('luisOut', luisDate, () => add(luisDate, -m(8_000), 'adjust', 'demo-nomina', 'Préstamo a Luis'))
  at('luisBack', luisBack, () => add(luisBack, m(3_000), 'adjust', 'demo-nomina', 'Pago de Luis'))
  at('pedro', pedroPaid, () => add(pedroPaid, m(6_500), 'income', 'demo-nomina', 'Pedro', BIZ_IN, { note: 'Bizcocho de boda' }))

  // Clients who pay for their website every month: one always on time, one two months behind, one who paid the next month
  // already, and one who still owes part of the last.
  const client = (id: string, name: string, concept: string, amount: number, day: number, from: number, extra: Partial<Client> = {}): Client => ({ id, name, concept, amount: m(amount), freq: 'monthly', day, since: addMonths(start, from, day), categoryId: 'negocio', active: true, createdAt: 0, ...extra })
  const clients = [
    client('demo-m-fe', 'Colmado La Fe', 'Página web', 2_500, 5, 0),
    client('demo-m-bella', 'Salón Bella', 'Página web', 2_000, 15, 1),
    client('demo-m-pena', 'Consultorio Peña', 'Citas en línea', 3_500, 1, 2),
    client('demo-m-titan', 'Gimnasio Titán', 'Mantenimiento', 1_800, 28, 2, { graceDays: 5 }),
  ]
  const charged = withCharges([], clients, base, today)
  const fees: { r: Receivable; date: ISODate; amount: number }[] = []
  for (const c of clients) {
    const mine = charged.filter((r) => r.clientId === c.id)
    const whole = c.id === 'demo-m-bella' ? mine.slice(0, -2) : c.id === 'demo-m-titan' ? mine.slice(0, -1) : c.id === 'demo-m-pena' ? [...mine, ...comingFees(c, charged, base, today, 1)] : mine
    for (const r of whole) fees.push({ r, date: r.date > today ? addDays(today, -1) : r.date, amount: r.amount })
    if (c.id === 'demo-m-titan' && mine.length) fees.push({ r: mine[mine.length - 1], date: mine[mine.length - 1].date, amount: m(800) })
  }
  for (const f of fees) at(f.r.id, f.date, () => add(f.date, f.amount, 'income', 'demo-nomina', f.r.person, 'negocio', { note: f.r.concept }))
  scheduled.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  let next = 0

  // Day-to-day spending.
  for (let d = start; d <= today; d = addDays(d, 1)) {
    while (next < scheduled.length && scheduled[next].date <= d) scheduled[next++].run()
    const free = () => (bal.get('demo-nomina') ?? 0) - m(5_000)
    // Cash only pays when there is cash in the wallet.
    const cashOr = (id: string, alt: string) => (id === 'demo-efectivo' && (bal.get('demo-efectivo') ?? 0) < m(600) ? alt : id)
    const dt = parseISO(d)
    const dow = dt.getDay()
    const isDec = d.slice(0, 7) === today.slice(0, 7)
    if (d === today) {
      add(d, m(150), 'expense', cashOr('demo-efectivo', 'demo-tdc'), 'Café de la esquina', 'cafe')
      continue
    }
    if (dow === 6) add(d, m(between(2_400, 3_800)), 'expense', pick(['demo-tdc', 'demo-nomina']), pick(['La Sirena', 'Supermercado Nacional', 'Jumbo', 'Bravo']), 'super')
    if (r() < 0.38) add(d, m(between(120, 420)), 'expense', cashOr(pick(['demo-efectivo', 'demo-nomina']), 'demo-nomina'), 'Colmado', 'super')
    if (r() < (isDec ? 0.2 : 0.13)) add(d, m(between(700, 1_900)), 'expense', 'demo-tdc', pick(['Adrian Tropical', 'Pizzarelli', 'Pollo Victorina', 'El Conuco']), 'restaurantes')
    if (r() < 0.1) add(d, m(between(450, 900)), 'expense', 'demo-tdc', 'PedidosYa', 'restaurantes')
    if (r() < 0.27) add(d, m(between(130, 260)), 'expense', cashOr(pick(['demo-tdc', 'demo-efectivo']), 'demo-tdc'), pick(['Juan Valdez', 'Krispy Kreme', 'Café de la esquina', 'Helados Bon']), 'cafe')
    if (r() < 0.33) add(d, m(between(150, 420)), 'expense', 'demo-tdc', pick(['Uber', 'inDrive', 'Uber']), 'transporte')
    if (dt.getDate() === 9 || dt.getDate() === 24) add(d, m(between(1_500, 2_200)), 'expense', 'demo-nomina', dt.getDate() === 9 ? 'Shell' : 'Texaco', 'transporte')
    if (r() < 0.06) add(d, m(between(600, 3_500)), 'expense', 'demo-tdc', pick(['Amazon', 'Shein', 'Temu']), 'compras')
    if (dt.getDate() === 11 && dt.getMonth() % 2 === 0) add(d, m(between(2_000, 5_500)), 'expense', 'demo-tdc', 'Plaza Lama', 'compras')
    if (dt.getDate() === 14) add(d, m(between(400, 1_400)), 'expense', 'demo-nomina', 'Farmacia Carol', 'salud')
    if (dt.getDate() === 19) add(d, m(between(500, 850)), 'expense', 'demo-tdc', 'Caribbean Cinemas', 'ocio')
    if (dt.getDate() === 27) add(d, m(between(900, 1_800)), 'expense', 'demo-tdc', 'Bar Zona Colonial', 'ocio')
    if (dt.getDate() === 6) add(d, m(between(1_300, 2_100)), 'expense', 'demo-nomina', 'Pet Shop', 'mascotas')
    if (isDec && dt.getDate() >= 6 && r() < 0.25) add(d, m(between(800, 2_800)), 'expense', 'demo-tdc', pick(['La Sirena', 'Amazon', 'Plaza Lama']), 'regalos')
    if (dt.getDate() === 28) add(d, m(between(330, 450)), 'income', 'demo-inversion', 'Intereses del certificado', 'inversiones')
    if (dt.getDate() === 16 && free() > m(7_500)) {
      add(d, m(7_500), 'transfer', 'demo-nomina', 'Ahorro mensual', undefined, { toAccountId: 'demo-ahorro' })
    }
    if (dt.getDate() === 18) {
      // Pay the whole statement when the account allows it, else as much as it can.
      const owed = Math.max(0, -(bal.get('demo-tdc') ?? 0))
      const pay = Math.min(owed, Math.max(0, free()))
      if (pay > 0) add(d, pay, 'transfer', 'demo-nomina', 'Pago de Visa Banreservas', undefined, { toAccountId: 'demo-tdc' })
    }
    if ((dt.getDate() === 2 || dt.getDate() === 17) && (bal.get('demo-efectivo') ?? 0) < m(1_800) && free() > m(3_500)) add(d, m(between(2_300, 3_500)), 'transfer', 'demo-nomina', 'Retiro en cajero', undefined, { toAccountId: 'demo-efectivo' })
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
      target: m(210_000),
      monthly: m(5_000),
      icon: 'Umbrella',
      color: 'blue',
      contributions: contributions(m(5_000), 16, monthDay(16), m(60_000)),
      accountId: 'demo-ahorro',
      order: 0,
      createdAt: 0,
    },
    {
      id: 'demo-g-viaje',
      name: 'Viaje a Samaná',
      kind: 'travel',
      target: m(45_000),
      targetDate: toISO(new Date(t0.getFullYear() + 1, 5, 15, 12)),
      icon: 'Plane',
      color: 'orange',
      contributions: contributions(m(2_500), 16, addMonths(monthDay(16), 2), m(6_000)),
      accountId: 'demo-ahorro',
      order: 1,
      createdAt: 0,
    },
    {
      id: 'demo-g-laptop',
      name: 'Laptop nueva',
      kind: 'purchase',
      target: m(65_000),
      icon: 'Laptop',
      color: 'teal',
      contributions: [{ id: 'c0', date: addMonths(monthDay(10), 4), amount: m(7_000) }],
      order: 2,
      createdAt: 0,
    },
  ]

  const b = (categoryId: string, amount: number, rollover = false): Budget => ({ categoryId, amount: m(amount), rollover })
  const budgets: Budget[] = [
    b('vivienda', 22_000),
    b('servicios', 6_800),
    b('suscripciones', 2_200),
    b('super', 15_000),
    b('restaurantes', 6_500),
    b('cafe', 2_000),
    b('transporte', 7_000),
    b('compras', 6_000),
    b('salud', 1_500, true),
    b('ocio', 2_500),
    b('cuidado', 2_500),
    b('mascotas', 2_000),
    b('regalos', 3_500, true),
    b('viajes', 2_500, true),
    b('seguros', 2_500, true),
  ]

  const settings: Settings = {
    ...base,
    onboarded: true,
    demo: true,
    method: 'flex',
    flexBudget: m(42_000),
    buffer: m(5_000),
  }
  const rules: Rule[] = [{ id: 'demo-rule-colmado', match: 'colmado', categoryId: 'super', createdAt: 0 }]

  const businesses: Business[] = [{ id: 'demo-b-reposteria', name: 'Repostería', icon: 'CakeSlice', color: 'pink', order: 0, createdAt: 0 }]
  const starter = defaultCategories()
  const top = starter.reduce((x, c) => Math.max(x, c.order), 0) + 1
  const categories: Category[] = [
    ...starter,
    { id: BIZ_IN, name: 'Repostería', kind: 'income', group: 'income', flex: 'flexible', icon: 'CakeSlice', color: 'pink', order: top, businessId: 'demo-b-reposteria' },
    { id: BIZ_OUT, name: 'Repostería', kind: 'expense', group: 'needs', flex: 'flexible', icon: 'CakeSlice', color: 'pink', order: top + 1, businessId: 'demo-b-reposteria' },
  ]

  const paid = (key: string, date: ISODate, amount: number, accountId: string): Receivable['payments'] => {
    const txId = ids[key]
    return txId ? [{ id: `p-${key}`, date, amount, accountId, txId }] : []
  }
  const receivables: Receivable[] = [
    { id: 'demo-o-carmen', person: 'Doña Carmen', concept: 'Bizcocho para 30 personas', kind: 'sale', amount: m(4_800), date: carmenDate, due: addDays(today, 3), categoryId: BIZ_IN, payments: paid('carmen', carmenDate, m(2_000), 'demo-efectivo'), note: 'Dio un adelanto al encargarlo.', createdAt: 0 },
    { id: 'demo-o-luis', person: 'Luis', concept: 'Préstamo', kind: 'loan', amount: m(8_000), date: luisDate, due: addDays(today, -5), accountId: 'demo-nomina', ...(ids.luisOut ? { txId: ids.luisOut } : {}), payments: paid('luisBack', luisBack, m(3_000), 'demo-nomina'), note: 'Para arreglar el carro.', createdAt: 0 },
    { id: 'demo-o-ana', person: 'Ana', concept: 'Cupcakes para la oficina', kind: 'sale', amount: m(1_800), date: addDays(today, -2), categoryId: BIZ_IN, payments: [], createdAt: 0 },
    { id: 'demo-o-pedro', person: 'Pedro', concept: 'Bizcocho de boda', kind: 'sale', amount: m(6_500), date: pedroDate, due: addDays(pedroDate, 10), categoryId: BIZ_IN, payments: paid('pedro', pedroPaid, m(6_500), 'demo-nomina'), closedAt: pedroPaid, createdAt: 0 },
  ]
  // A month is written down once something of it was paid; the rest is worked out from each client.
  for (const { r, date, amount } of fees) {
    const written: Receivable = { ...r, payments: paid(r.id, date, amount, 'demo-nomina') }
    delete written.virtual
    if (amount >= r.amount) written.closedAt = date
    receivables.push(written)
  }
  return { settings, accounts, txs, recurring: recur, goals, budgets, rules, categories, businesses, receivables, clients }
}
