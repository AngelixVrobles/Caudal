// Clients who pay you a fee every month, or every few. What each one owes is worked out from their terms, never written by
// the calendar: opening the app saves nothing, and two devices cannot make the same charge twice. A charge is written down
// the day it is paid, changed or let go, with the same id on every device.
import type { Account, AppData, Client, FeeFreq, Receivable, Recurring, Settings, Tx } from '../data/types'
import { addDays, addMonths, diffDays, monthKey, parseISO, type ISODate } from '../lib/dates'
import { convert, exchange } from '../lib/money'
import { norm, sameMerchant, uid } from '../lib/text'
import { debtors, isOpen, isOwed, leftOf, owedLinks, paidOf, pay, payDebts, samePerson, unpriced, type Stamp } from './owed'

export const FEE_STEP: Record<FeeFreq, number> = { monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6, yearly: 12 }
export const FEE_FREQS = Object.keys(FEE_STEP) as FeeFreq[]
export const isFeeFreq = (f: unknown): f is FeeFreq => typeof f === 'string' && f in FEE_STEP

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const monthWord = (date: ISODate) => MONTHS[parseISO(date).getMonth()]

// --- the charges ----------------------------------------------------------------------------------

/** The nth charge of a client's terms, from 0. A charge on the 31st falls on the last day of a shorter month. */
const chargeDate = (c: Pick<Client, 'since' | 'freq' | 'day'>, n: number): ISODate => addMonths(c.since, n * FEE_STEP[c.freq], c.day)

/** One per client and month: the same on every device. */
const chargeId = (clientId: string, date: ISODate) => `men-${clientId}-${monthKey(date)}`

/** The first time a day of the month comes, from a date on. */
export function dayFrom(day: number, from: ISODate): ISODate {
  const d = addMonths(from, 0, day)
  return d < from ? addMonths(from, 1, day) : d
}

/** "Mensualidad de enero", "Cuota de enero a marzo", "Anualidad 2027". */
export function chargeName(freq: FeeFreq, date: ISODate): string {
  const m = parseISO(date).getMonth()
  const at = (n: number) => MONTHS[(m + n) % 12]
  if (freq === 'monthly') return `Mensualidad de ${at(0)}`
  if (freq === 'bimonthly') return `Cuota de ${at(0)} y ${at(1)}`
  if (freq === 'yearly') return `Anualidad ${date.slice(0, 4)}`
  return `Cuota de ${at(0)} a ${at(FEE_STEP[freq] - 1)}`
}

/** A charge without what it is for: "Mensualidad de enero". */
export const feeName = (r: Pick<Receivable, 'concept'>) => r.concept.split(' · ')[0]

/** The month of a monthly fee, "enero"; the others go by their name, "la cuota de enero a marzo". */
function feeWord(r: Receivable): { word: string; monthly: boolean } {
  const name = feeName(r)
  const month = /^Mensualidad de (\p{L}+)$/u.exec(name)?.[1]
  return month ? { word: month, monthly: true } : { word: `la ${name.charAt(0).toLowerCase()}${name.slice(1)}`, monthly: false }
}

/** Some charges inside a sentence: "enero", "enero y febrero", "de enero a abril", "3 cuotas". */
export function feeWords(fees: Receivable[]): string {
  const words = fees.map(feeWord)
  if (words.length < 2) return words[0]?.word ?? ''
  if (!words.every((w) => w.monthly)) return `${words.length} cuotas`
  const list = words.map((w) => w.word)
  if (list.length === 2) return list.join(' y ')
  const year = (i: number) => (fees[0].date.slice(0, 4) === fees[fees.length - 1].date.slice(0, 4) ? '' : ` de ${fees[i].date.slice(0, 4)}`)
  const row = fees.every((r, i) => !i || monthKey(r.date) === monthKey(addMonths(fees[i - 1].date, 1)))
  if (row) return `de ${list[0]}${year(0)} a ${list[list.length - 1]}${year(fees.length - 1)}`
  return list.length < 5 ? `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}` : `${list.length} meses`
}

/** What a payment does to a client's charges: "Cubre enero y abona a febrero". */
export function feesPaid(fees: Receivable[]): string {
  const whole = fees.filter((r) => !isOpen(r))
  const part = fees.find(isOpen)
  const rest = part ? `abona a ${feeWord(part).word}` : ''
  if (!whole.length) return rest && rest.charAt(0).toUpperCase() + rest.slice(1)
  return `Cubre ${feeWords(whole)}${rest ? ` y ${rest}` : ''}`
}

/** The last month a charge is for, "marzo", or "enero de 2028" in another year. */
export function coversTo(freq: FeeFreq, date: ISODate, today: ISODate): string {
  const last = addMonths(date, FEE_STEP[freq] - 1, 1)
  return `${monthWord(last)}${last.slice(0, 4) === today.slice(0, 4) ? '' : ` de ${last.slice(0, 4)}`}`
}

/** What a client's fee is worth in your main currency. */
export const feeBase = (c: Pick<Client, 'amount' | 'currency'>, s: Pick<Settings, 'baseCurrency' | 'rates'>) => convert(c.amount, c.currency ?? s.baseCurrency, s.baseCurrency, s.rates)

/** A client's currency when you have not said what it is worth. */
export const unpricedFee = (c: Pick<Client, 'currency'>, s: Settings) => (c.currency && exchange(1, c.currency, s.baseCurrency, s) === null ? c.currency : undefined)

function chargeOf(c: Client, date: ISODate, s: Pick<Settings, 'baseCurrency' | 'rates'>): Receivable {
  const name = chargeName(c.freq, date)
  const r: Receivable = {
    id: chargeId(c.id, date),
    person: c.name,
    concept: c.concept ? `${name} · ${c.concept}` : name,
    kind: 'sale',
    amount: feeBase(c, s),
    date,
    due: c.graceDays ? addDays(date, c.graceDays) : date,
    payments: [],
    clientId: c.id,
    virtual: true,
    createdAt: c.createdAt,
  }
  if (c.categoryId) r.categoryId = c.categoryId
  if (c.currency && c.currency !== s.baseCurrency) r.fee = { cents: c.amount, currency: c.currency }
  return r
}

/** Far more than anyone will leave unpaid: a wrong date must not hang the app. */
const MAX_CHARGES = 600

/**
 * What people owe you, with the clients' charges up to today: the ones written down, and one for each date of their terms
 * that is not. Only in memory.
 */
export function withCharges(stored: Receivable[], clients: Client[], s: Pick<Settings, 'baseCurrency' | 'rates'>, today: ISODate): Receivable[] {
  if (!clients.length) return stored
  const by = new Map(clients.map((c) => [c.id, c]))
  const out: Receivable[] = []
  const written = new Set<string>()
  for (const r of stored) {
    const c = r.clientId ? by.get(r.clientId) : undefined
    if (!c) {
      out.push(r)
      continue
    }
    // A month paid ahead whose payment was deleted: nobody owes it until its day comes.
    if (r.date > today && !r.payments.length && !r.closedAt) continue
    written.add(r.id)
    // The name is the client's, and a fee in dollars is worth what the dollar is worth until something of it is paid.
    const reprice = r.fee && !r.payments.length && !r.closedAt
    out.push(r.person === c.name && !reprice ? r : { ...r, person: c.name, ...(reprice && r.fee ? { amount: convert(r.fee.cents, r.fee.currency, s.baseCurrency, s.rates) } : {}) })
  }
  for (const c of clients) {
    if (!c.active) continue
    for (let n = 0; n < MAX_CHARGES; n++) {
      const date = chargeDate(c, n)
      if (date > today) break
      if (!written.has(chargeId(c.id, date))) out.push(chargeOf(c, date, s))
    }
  }
  return out
}

const oldest = (a: Receivable, b: Receivable) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)

/** All the charges of a client so far, the oldest first. */
export const feesOf = (rs: Receivable[], clientId: string) => rs.filter((r) => r.clientId === clientId).sort(oldest)

/** What a client owes by now, the oldest first. */
export const owedFees = (rs: Receivable[], clientId: string, today: ISODate) => feesOf(rs, clientId).filter((r) => isOwed(r, today))

/** The next charges of a client that are not paid, after today. */
export function comingFees(c: Client, rs: Receivable[], s: Pick<Settings, 'baseCurrency' | 'rates'>, today: ISODate, count: number): Receivable[] {
  const out: Receivable[] = []
  if (!c.active) return out
  const written = new Map(rs.filter((r) => r.clientId === c.id && r.date > today).map((r) => [r.id, r]))
  for (let n = 0; n < MAX_CHARGES && out.length < count; n++) {
    const date = chargeDate(c, n)
    if (date <= today) continue
    const had = written.get(chargeId(c.id, date))
    if (!had) out.push(chargeOf(c, date, s))
    else if (isOpen(had)) out.push(had)
  }
  return out
}

/** The last charge a client has paid in a row from today on: "pagado hasta marzo". */
export function paidUntil(c: Client, rs: Receivable[], today: ISODate): Receivable | undefined {
  const next = new Map(rs.filter((r) => r.clientId === c.id && r.date > today && feeState(r, today) === 'paid').map((r) => [r.id, r]))
  let last: Receivable | undefined
  for (let n = 0; n < MAX_CHARGES && next.size; n++) {
    const date = chargeDate(c, n)
    if (date <= today) continue
    const r = next.get(chargeId(c.id, date))
    if (!r) break
    last = r
  }
  return last
}

export type FeeState = 'late' | 'today' | 'due' | 'soon' | 'paid' | 'skipped'

/** Where a charge stands: paid, let go, past its day, for today, charged with days left to pay, or still to come. */
export function feeState(r: Receivable, today: ISODate): FeeState {
  if (!isOpen(r)) return r.forgiven && !paidOf(r) ? 'skipped' : 'paid'
  const due = r.due ?? r.date
  if (due < today) return 'late'
  if (due === today) return 'today'
  return r.date > today ? 'soon' : 'due'
}

// --- paying them ------------------------------------------------------------------------------------

/** What is left of a charge in a currency. A fee agreed in that currency is that fee, whatever its rate is today. */
export function leftIn(r: Receivable, currency: string, s: Settings): number {
  const left = leftOf(r)
  if (r.fee?.currency === currency && r.amount) return Math.round((r.fee.cents * left) / r.amount)
  return exchange(left, s.baseCurrency, currency, s) ?? left
}

/** How far a payment in another currency can be from the fee and still be that fee: the rate was whichever they used. */
const RATE_ROOM = 0.05

/** How many of these charges, from the first one, a payment is for exactly. None when it does not match. */
export function covers(s: Settings, fees: Receivable[], cents: number, currency: string): number {
  let sum = 0
  let best = 0
  let off = Infinity
  fees.forEach((r, i) => {
    sum += leftIn(r, currency, s)
    const d = Math.abs(cents - sum)
    if (d < off && d <= ((r.fee?.currency ?? s.baseCurrency) === currency ? 0 : sum * RATE_ROOM)) {
      best = i + 1
      off = d
    }
  })
  return best
}

export interface Paid {
  debts: Receivable[]
  txs: Tx[]
  /** What was left over, in the account's currency. */
  rest: number
}

interface PayIn {
  /** In the account's currency. */
  amount: number
  accountId: string
  date: ISODate
}

/** Settles these charges with exactly this money. In another currency, each one is worth its part of what came in. */
function settle(data: AppData, s: Settings, fees: Receivable[], p: PayIn, by?: Stamp): Paid {
  const cur = data.accounts.find((a) => a.id === p.accountId)?.currency ?? s.baseCurrency
  const sum = fees.reduce((n, r) => n + leftIn(r, cur, s), 0)
  const debts: Receivable[] = []
  const txs: Tx[] = []
  let left = p.amount
  fees.forEach((r, i) => {
    const cents = i === fees.length - 1 ? left : Math.round((p.amount * leftIn(r, cur, s)) / sum)
    left -= cents
    const own = (r.fee?.currency ?? s.baseCurrency) === cur
    const amount = own ? leftOf(r) : convert(cents, cur, s.baseCurrency, s.rates)
    const done = pay(data, s, own ? r : { ...r, amount: paidOf(r) + amount }, amount, { accountId: p.accountId, date: p.date, cents }, by)
    debts.push(done.r)
    txs.push(done.tx)
  })
  return { debts, txs, rest: 0 }
}

/** The most months one payment can take in one go. */
export const MAX_MONTHS = 24

/** A client's charges in the order they are paid: what they owe, the oldest first, and then the ones to come. */
export const feeQueue = (c: Client, rs: Receivable[], s: Settings, today: ISODate, count = MAX_MONTHS) => {
  const owed = owedFees(rs, c.id, today)
  return [...owed, ...comingFees(c, rs, s, today, Math.max(0, count - owed.length))]
}

/** A payment from a client for their fees: whole charges from the oldest, and what is left on the next one. */
export function payFees(data: AppData, s: Settings, fees: Receivable[], p: PayIn, by?: Stamp): Paid {
  const cur = data.accounts.find((a) => a.id === p.accountId)?.currency ?? s.baseCurrency
  const n = covers(s, fees, p.amount, cur)
  if (n) return settle(data, s, fees.slice(0, n), p, by)
  const debts: Receivable[] = []
  const txs: Tx[] = []
  let rest = p.amount
  for (const r of fees) {
    if (rest <= 0) break
    const whole = leftIn(r, cur, s)
    const cents = Math.min(rest, whole)
    rest -= cents
    const amount = cents >= whole ? leftOf(r) : Math.min(leftOf(r), Math.round((leftOf(r) * cents) / whole))
    if (amount <= 0) continue
    const done = pay(data, s, r, amount, { accountId: p.accountId, date: p.date, cents }, by)
    debts.push(done.r)
    txs.push(done.tx)
  }
  return { debts, txs, rest }
}

/** An income from this client you had already written down, that pays this charge whole and that no debt counts. */
export function notedFee(data: AppData, s: Settings, c: Client, r: Receivable, today: ISODate): Tx | undefined {
  const links = owedLinks(data.receivables)
  const since = addDays(r.date, -31)
  const currency = new Map(data.accounts.map((a) => [a.id, a.currency]))
  let best: Tx | undefined
  let off = Infinity
  // The newest first.
  for (const t of data.txs) {
    if (t.date < since) break
    if (t.type !== 'income' || t.date > today || t.recurringId || links.has(t.id) || !sameMerchant(t.payee, c.name)) continue
    if (!covers(s, [r], t.amount, currency.get(t.accountId) ?? s.baseCurrency)) continue
    const d = Math.abs(diffDays(t.date, r.date))
    if (d < off) {
      best = t
      off = d
    }
  }
  return best
}

/** A charge paid with an income that was already there: it stays as it is, now as this payment. */
export function payWith(data: AppData, s: Settings, r: Receivable, t: Tx): Receivable {
  const [d] = payFees(data, s, [r], { amount: t.amount, accountId: t.accountId, date: t.date }).debts
  return { ...d, payments: d.payments.map((p, i) => (i === d.payments.length - 1 ? { ...p, txId: t.id } : p)) }
}

/** The accounts where a client can pay you: the ones whose money can be counted. */
export const feeAccounts = (data: AppData, s: Settings): Account[] => data.accounts.filter((a) => !a.archived && a.type !== 'credit' && a.type !== 'loan' && !unpriced(data, s, a.id))

/** Where a client pays: the account of their last payment, or of the last one from any client with a fee in that currency. Before the first, the only account there is in it. */
export function feeAccount(data: AppData, s: Settings, c: Client): Account | undefined {
  const live = new Map(feeAccounts(data, s).map((a) => [a.id, a]))
  const cur = new Map(data.clients.map((x) => [x.id, x.currency ?? s.baseCurrency]))
  const mine = c.currency ?? s.baseCurrency
  let best: { a: Account; own: boolean; date: ISODate; at: number } | undefined
  for (const r of data.receivables) {
    if (!r.clientId || (r.clientId !== c.id && cur.get(r.clientId) !== mine)) continue
    const own = r.clientId === c.id
    for (const p of r.payments) {
      const a = live.get(p.accountId ?? '')
      if (!a || (best && (best.own && !own))) continue
      const at = p.at ?? 0
      if (!best || (own && !best.own) || p.date > best.date || (p.date === best.date && at > best.at)) best = { a, own, date: p.date, at }
    }
  }
  if (best) return best.a
  const same = [...live.values()].filter((a) => a.currency === mine)
  return same.length === 1 ? same[0] : undefined
}

/** The clients with a name, the ones you are charging. */
export const clientsNamed = (clients: Client[], person: string) => clients.filter((c) => c.active && samePerson(c.name, person))

/**
 * A payment from someone, when all that is known is who and how much: what they owe first (see payDebts) and, from a
 * client, whole months ahead when what is left is exactly that. The rest was not owed.
 */
export function payPerson(data: AppData, s: Settings, rs: Receivable[], p: PayIn & { person: string }, today: ISODate, by?: Stamp): Paid {
  const cur = data.accounts.find((a) => a.id === p.accountId)?.currency ?? s.baseCurrency
  const mine = clientsNamed(data.clients, p.person)
  const total = convert(p.amount, cur, s.baseCurrency, s.rates)
  const items = debtors(rs, today).find((d) => samePerson(d.person, p.person))?.items ?? []
  if (!items.some((r) => leftOf(r) === total)) {
    for (const c of mine) {
      const fees = owedFees(rs, c.id, today)
      const n = covers(s, fees, p.amount, cur)
      if (n) return settle(data, s, fees.slice(0, n), p, by)
    }
  }
  const out = payDebts(data, s, rs, p, today, by)
  if (out.rest <= 0) return out
  for (const c of mine) {
    // Up to a year. In another currency only one: with the room its rate needs, a payment for something else would pass for several.
    const ahead = comingFees(c, rs, s, today, (c.currency ?? s.baseCurrency) === cur ? 12 : 1)
    const n = covers(s, ahead, out.rest, cur)
    if (!n) continue
    const more = settle(data, s, ahead.slice(0, n), { ...p, amount: out.rest }, by)
    return { debts: [...out.debts, ...more.debts], txs: [...out.txs, ...more.txs], rest: 0 }
  }
  return out
}

// --- changing a client ------------------------------------------------------------------------------

/** A charge as it is saved. */
const written = (r: Receivable): Receivable => {
  const out = { ...r }
  delete out.virtual
  return out
}

/** The charges a client's terms made so far that nobody has written down yet. */
const unwritten = (rs: Receivable[], clientId: string) => feesOf(rs, clientId).filter((r) => r.virtual)

export const sameFee = (a: Client, b: Client) => a.amount === b.amount && (a.currency ?? '') === (b.currency ?? '')
const sameDays = (a: Client, b: Client) => a.freq === b.freq && a.day === b.day

/** What a client owes and has paid nothing of: what a new fee can change. */
export const openFees = (rs: Receivable[], clientId: string, today: ISODate) => owedFees(rs, clientId, today).filter((r) => !r.payments.length)

/** Nothing of theirs is written down yet: all their charges can still be worked out again. */
export const isFresh = (rs: Receivable[], clientId: string) => !rs.some((r) => r.clientId === clientId && !r.virtual)

/** The next charge of a client's terms that is not paid, not even in part: where new terms can start. */
export function nextFree(c: Client, rs: Receivable[], from: ISODate): ISODate {
  const taken = new Set(rs.filter((r) => r.clientId === c.id && !r.virtual).map((r) => r.id))
  for (let n = 0; n < MAX_CHARGES; n++) {
    const date = chargeDate(c, n)
    if (date >= from && !taken.has(chargeId(c.id, date))) return date
  }
  return dayFrom(c.day, from)
}

export interface ClientChange {
  client: Client
  /** Charges written down so they keep the terms they were made with, or given the new fee. */
  charges: Receivable[]
}

/**
 * A client's new terms, from the charge of `next.since`. What was charged before keeps the ones it had, unless `pending`:
 * then what they owe and have not started to pay takes the new fee too.
 */
export function changeClient(rs: Receivable[], s: Settings, prev: Client, next: Client, today: ISODate, pending = false): ClientChange {
  const out = newTerms(rs, s, prev, next, today, pending)
  if (prev.categoryId === next.categoryId) return out
  // What is still to be paid goes to the new category too, whenever it was written down.
  const at = new Map(out.charges.map((r) => [r.id, r]))
  for (const r of rs) if (r.clientId === prev.id && !r.virtual && isOpen(r) && !at.has(r.id)) at.set(r.id, r)
  return { ...out, charges: [...at.values()].map((r) => ({ ...r, categoryId: next.categoryId })) }
}

function newTerms(rs: Receivable[], s: Settings, prev: Client, next: Client, today: ISODate, pending: boolean): ClientChange {
  const same = sameFee(prev, next)
  if (!prev.active || (same && sameDays(prev, next) && prev.since === next.since)) return { client: next, charges: [] }
  // Nothing is written yet: the new terms are worked out from the start.
  if (isFresh(rs, prev.id) && (pending || same)) return { client: next, charges: [] }
  const charges = unwritten(rs, prev.id).map(written)
  const start = nextFree(prev, rs, addDays(today, 1))
  // Never before what is charged already: those months would be charged twice.
  const client: Client = { ...next, since: monthKey(next.since) >= monthKey(start) ? next.since : addMonths(start, 0, next.day) }
  if (!pending || same) return { client, charges }
  const fee = next.currency && next.currency !== s.baseCurrency ? { cents: next.amount, currency: next.currency } : undefined
  const at = new Map(charges.map((r) => [r.id, r]))
  for (const r of openFees(rs, prev.id, today)) {
    const r2: Receivable = { ...written(r), amount: feeBase(next, s) }
    if (fee) r2.fee = fee
    else delete r2.fee
    at.set(r.id, r2)
  }
  return { client, charges: [...at.values()] }
}

/** No new charges from today: what they already owe stays. */
export const pauseClient = (rs: Receivable[], c: Client): ClientChange => ({ client: { ...c, active: false }, charges: unwritten(rs, c.id).map(written) })

/** Charging again from their next charge, today or later. */
export const resumeClient = (rs: Receivable[], c: Client, today: ISODate): Client => ({ ...c, active: true, since: nextFree(c, rs, today) })

/** A charge you will not collect, or one you will after all. */
export function skipFee(r: Receivable, today: ISODate): Receivable {
  const out = written(r)
  if (isOpen(r)) {
    out.closedAt = today
    out.forgiven = leftOf(r)
  } else {
    delete out.closedAt
    delete out.forgiven
  }
  return out
}

// --- the ones you had as fixed income ------------------------------------------------------------------

const JOB = /\b(nomina|sueldo|salario|quincena|trabajo|empleo|pension)\b/

/** Fixed income that may be a client's fee: monthly or longer, and not your job. */
export const feeCandidates = (data: Pick<AppData, 'recurring'>) => data.recurring.filter((r) => r.active && r.type === 'income' && isFeeFreq(r.freq) && r.categoryId !== 'salario' && !JOB.test(norm(r.name)))

/** A fixed income as a client: the same fee, from its next date on. */
export function clientFrom(r: Recurring, data: Pick<AppData, 'accounts'>, s: Settings, now = Date.now()): Client {
  const currency = data.accounts.find((a) => a.id === r.accountId)?.currency ?? s.baseCurrency
  const c: Client = {
    id: uid(),
    name: r.name.slice(0, 40),
    concept: '',
    amount: r.amount,
    freq: isFeeFreq(r.freq) ? r.freq : 'monthly',
    day: parseISO(r.nextDate).getDate(),
    since: r.nextDate,
    active: true,
    createdAt: now,
  }
  if (currency !== s.baseCurrency) c.currency = currency
  if (r.categoryId) c.categoryId = r.categoryId
  return c
}

// --- a month at a glance -----------------------------------------------------------------------------

export interface ClientRow {
  c: Client
  /** Their charge of the month shown, when they have one. */
  fee?: Receivable
  state?: FeeState
  /** All they owe by today, the oldest first, and how much that is. */
  owed: Receivable[]
  left: number
  /** Their next charge, when it is not in the month shown. */
  next?: Receivable
}

export interface FeeMonth {
  rows: ClientRow[]
  /** How many have a charge this month, without the ones you let go, and how many have paid it. */
  count: number
  paid: number
  /** What the month's charges add up to, and what has come in of it. */
  expected: number
  collected: number
  /** Owed from before today, by everyone. */
  late: number
  lateClients: number
}

const RANK: Record<FeeState, number> = { late: 0, today: 1, due: 2, soon: 3, paid: 4, skipped: 5 }

/** Each client's month (any date of it): the ones that need you first. */
export function feeMonth(data: Pick<AppData, 'clients' | 'receivables'>, s: Settings, month: ISODate, today: ISODate): FeeMonth {
  const key = monthKey(month)
  const now = key === monthKey(today)
  const out: FeeMonth = { rows: [], count: 0, paid: 0, expected: 0, collected: 0, late: 0, lateClients: 0 }
  for (const c of data.clients) {
    const fees = feesOf(data.receivables, c.id)
    const owed = fees.filter((r) => isOwed(r, today))
    const coming = comingFees(c, data.receivables, s, today, MAX_MONTHS)
    const fee = fees.find((r) => monthKey(r.date) === key) ?? coming.find((r) => monthKey(r.date) === key)
    const late = owed.reduce((n, r) => (feeState(r, today) === 'late' ? n + leftOf(r) : n), 0)
    if (late) {
      out.late += late
      out.lateClients++
    }
    const state = fee && feeState(fee, today)
    if (fee && state !== 'skipped') {
      const got = Math.min(paidOf(fee), fee.amount)
      out.count++
      out.expected += fee.amount - (fee.forgiven ?? 0)
      out.collected += got
      if (state === 'paid') out.paid++
    }
    out.rows.push({ c, fee, state, owed, left: owed.reduce((n, r) => n + leftOf(r), 0), next: coming.find((r) => r.id !== fee?.id) })
  }
  /** This month, what is late from before counts first; in another one, only its own charge. */
  const rank = (r: ClientRow) => {
    if (now && r.owed.some((x) => feeState(x, today) === 'late')) return 0
    if (r.state) return RANK[r.state]
    return r.c.active ? 6 : 7
  }
  const when = (r: ClientRow) => (now ? r.owed[0]?.date : undefined) ?? r.fee?.date ?? r.next?.date ?? '9999'
  out.rows.sort((a, b) => rank(a) - rank(b) || (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : a.c.name.localeCompare(b.c.name, s.locale)))
  return out
}

export interface FeeYear {
  /** Each client that has a charge this year, by name, with its charge of every month, January first. */
  rows: { c: Client; cells: (Receivable | undefined)[] }[]
  /** What came in for each month's charges. */
  collected: number[]
}

/** The whole year, client by client and month by month. */
export function feeYear(data: Pick<AppData, 'clients' | 'receivables'>, s: Settings, year: number, today: ISODate): FeeYear {
  const collected = Array<number>(12).fill(0)
  const rows: FeeYear['rows'] = []
  for (const c of data.clients) {
    const cells = Array<Receivable | undefined>(12).fill(undefined)
    for (const r of [...comingFees(c, data.receivables, s, today, MAX_MONTHS), ...feesOf(data.receivables, c.id)]) {
      if (r.date.slice(0, 4) !== String(year)) continue
      const m = parseISO(r.date).getMonth()
      cells[m] = r
    }
    if (!cells.some(Boolean)) continue
    cells.forEach((r, m) => {
      if (r) collected[m] += Math.min(paidOf(r), r.amount)
    })
    rows.push({ c, cells })
  }
  return { rows, collected }
}

/** A charge of a client you still have: it is followed in Mensualidades. */
export const isFee = (clients: Client[]) => {
  const ids = new Set(clients.map((c) => c.id))
  return (r: Receivable) => !!r.clientId && ids.has(r.clientId)
}

/** What the clients you are charging pay per month: a yearly fee counts one twelfth. */
export const perMonth = (clients: Client[], s: Settings) => Math.round(clients.reduce((n, c) => (c.active ? n + feeBase(c, s) / FEE_STEP[c.freq] : n), 0))

/** Fees to come in the next days, one line per date. */
export function feesSoon(data: Pick<AppData, 'clients' | 'receivables'>, s: Settings, today: ISODate, days: number): { date: ISODate; fees: Receivable[] }[] {
  const end = addDays(today, days)
  const by = new Map<ISODate, Receivable[]>()
  for (const c of data.clients)
    for (const r of comingFees(c, data.receivables, s, today, 2)) {
      if (r.date > end) continue
      const at = by.get(r.date)
      if (at) at.push(r)
      else by.set(r.date, [r])
    }
  return [...by.entries()].map(([date, fees]) => ({ date, fees })).sort((a, b) => (a.date < b.date ? -1 : 1))
}
