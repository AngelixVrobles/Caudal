// What the quick entry understood, on its way to be saved: a movement, money someone owes you, or someone paying it.
import type { AppData, Receivable, Settings, Tx, TxSource } from '../data/types'
import { isDebtType } from '../data/defaults'
import type { ISODate } from '../lib/dates'
import { convert, exchange, fmtMoney } from '../lib/money'
import { norm, uid } from '../lib/text'
import { payPerson } from './clients'
import { isOwed, knownPeople, leftOf, loanTx, samePerson, undoOf, unpriced } from './owed'
import { debtorIn, defaultAccount, draftTx, guessCategory, type Parsed } from './parse'

export type Entry = Pick<
  Parsed,
  'amount' | 'how' | 'missing' | 'said' | 'noRate' | 'type' | 'date' | 'payee' | 'categoryId' | 'accountId' | 'toAccountId' | 'toAmount' | 'months' | 'note' | 'tags' | 'owed' | 'from' | 'owing'
>

/** Bought and not paid yet: nothing left your accounts. On a card or a loan it is one more debt, and that can be saved. */
export const isUnpaid = (data: AppData, e: Entry) => e.owing === 'unpaid' && !isDebtType(data.accounts.find((a) => a.id === e.accountId)?.type ?? 'cash')

/** Someone paying what they owe you, or a loan leaving an account: the currency whose rate is missing to count it. */
export const lacksRate = (data: AppData, s: Settings, e: Entry) => ((e.owed ? e.owed.out : e.type === 'income' && e.from) ? unpriced(data, s, e.accountId) : undefined)

/** Whether it has all it needs to be saved. */
export function isReady(data: AppData, s: Settings, e: Entry): boolean {
  if (lacksRate(data, s, e)) return false
  if (e.owed) return !!e.owed.person.trim() && !!e.amount && e.amount > 0 && (!e.owed.out || !!e.accountId)
  return !isUnpaid(data, e) && !!draftTx(e, { id: '', source: 'quick', createdAt: 0 })
}

// --- changing one -------------------------------------------------------------------------------

/** What it is: a movement, something sold on credit, or money you lent. */
export type What = 'expense' | 'income' | 'transfer' | 'sale' | 'loan'
export const whatIs = (e: Pick<Entry, 'type' | 'owed'>): What => e.owed?.kind ?? e.type

/** The amount in another currency. What was said in dollars is still those dollars, and it shows: "US$42". */
function priced(s: Settings, e: Entry, said: NonNullable<Entry['said']>, currency: string): Partial<Entry> {
  const asSaid = fmtMoney(said.cents, said.currency, s.locale)
  const amount = exchange(said.cents, said.currency, currency, s)
  return {
    said,
    amount,
    noRate: amount === null ? said.currency : undefined,
    // "20 × US$5" stays as it is, whatever the account.
    how: e.how && e.how !== asSaid ? e.how : currency === said.currency ? undefined : asSaid,
  }
}

/** The same entry from another account, or to another one. */
export function moveTo(data: AppData, s: Settings, e: Entry, to: { accountId?: string; toAccountId?: string }): Partial<Entry> {
  const accountId = 'accountId' in to ? to.accountId : e.accountId
  let toAccountId = 'toAccountId' in to ? to.toAccountId : e.toAccountId
  if (toAccountId === accountId) toAccountId = undefined
  // A debt is counted in your main currency, wherever its money came from.
  if (e.owed || !e.said) return { accountId, toAccountId, toAmount: undefined }
  const currencyOf = (id: string | undefined) => data.accounts.find((a) => a.id === id)?.currency
  const { said } = e
  const here = currencyOf(accountId) ?? said.currency
  const arrives = e.type === 'transfer' && here !== said.currency && currencyOf(toAccountId) === said.currency
  return { ...priced(s, e, said, here), ...(arrives ? { how: undefined } : {}), accountId, toAccountId, toAmount: arrives ? said.cents : undefined }
}

/** The same entry as something else: the expense that was a sale, the money someone owes you. */
export function turnInto(data: AppData, s: Settings, today: ISODate, e: Entry, what: What): Partial<Entry> {
  if (what === whatIs(e)) return {}
  const live = data.accounts.filter((a) => !a.archived)
  const at = live.find((a) => a.id === e.accountId)
  /** The account it has, when the money can come into it or leave it for someone. */
  const own = at && !isDebtType(at.type) ? at.id : undefined
  const name = e.payee.trim() || (e.owed?.person.trim() ?? '')
  const guess = (type: 'expense' | 'income') => guessCategory(data, name, type).id
  const incomeCategory = () => guess('income') ?? data.categories.find((c) => c.id === 'otros_ingresos' && !c.archived)?.id
  const was = e.owed ? s.baseCurrency : (at?.currency ?? s.baseCurrency)
  const said = e.said ?? (e.amount ? { cents: e.amount, currency: was } : undefined)
  const inCurrency = (currency: string) => (said && (e.said || currency !== was) ? priced(s, e, said, currency) : {})
  const clean: Partial<Entry> = { owed: undefined, from: undefined, owing: undefined, categoryId: undefined, accountId: undefined, toAccountId: undefined, toAmount: undefined, months: undefined }

  if (what === 'sale' || what === 'loan') {
    // "Juan 5000": a word that is nothing you buy or sell is who owes it.
    const someone = e.owed?.person || e.from || debtorIn(name, data) || knownPeople(data.receivables).find((p) => samePerson(p, name))
    const person = someone || (name && !guess('expense') && !guess('income') ? name : '')
    const accountId = what === 'loan' ? (own ?? defaultAccount({ ...data, accounts: live.filter((a) => !isDebtType(a.type)) }, today, 'expense')) : undefined
    return {
      ...clean,
      ...inCurrency(s.baseCurrency),
      type: what === 'sale' ? 'income' : 'expense',
      payee: samePerson(e.payee, person) || (!!e.from && samePerson(e.payee, e.from)) || (!someone && person) ? '' : e.payee,
      owed: { kind: what, person, out: !!accountId, ...(e.owed?.due ? { due: e.owed.due } : {}) },
      categoryId: what === 'sale' ? incomeCategory() : undefined,
      accountId,
    }
  }
  const accountId = (what === 'expense' ? at?.id : own) ?? defaultAccount(data, today, what)
  return {
    ...clean,
    ...inCurrency(live.find((a) => a.id === accountId)?.currency ?? s.baseCurrency),
    type: what,
    payee: name,
    accountId,
    ...(what === 'income' ? { categoryId: incomeCategory(), from: debtorIn(name, data) } : {}),
    ...(what === 'expense' ? { categoryId: guess('expense') } : {}),
    // On a card, what is not a purchase is a payment to it.
    ...(what === 'transfer' && at && !own ? { toAccountId: at.id } : {}),
  }
}

// --- who owes what, once it is saved ----------------------------------------------------------------

export interface Effect {
  /** What this person owes before it and after it, in base-currency cents. */
  before: number
  after: number
  /** Paid on top of what they owed. */
  over: number
  /** The charges of a client it pays, as it leaves them. */
  fees: Receivable[]
}

const owedBy = (rs: Iterable<Receivable>, person: string, today: ISODate) => {
  let n = 0
  for (const r of rs) if (samePerson(r.person, person) && isOwed(r, today)) n += leftOf(r)
  return n
}

/** For each entry about someone's debt, where it leaves them. Two in one line about the same person go one after the other. */
export function effects(data: AppData, s: Settings, today: ISODate, entries: (Entry & { include?: boolean })[]): (Effect | undefined)[] {
  let rs = new Map(data.receivables.map((r) => [r.id, r]))
  /** What the line itself says they owe, on top of what was written down. */
  const more = new Map<string, number>()
  return entries.map((e) => {
    const person = e.owed?.person ?? (e.type === 'income' ? e.from : '') ?? ''
    const key = norm(person)
    if (!key) return undefined
    const before = owedBy(rs.values(), person, today) + (more.get(key) ?? 0)
    if (e.owed || !e.amount || !e.accountId) {
      const after = before + (e.owed ? (e.amount ?? 0) : 0)
      if (e.owed && e.include !== false) more.set(key, (more.get(key) ?? 0) + (e.amount ?? 0))
      return { before, after, over: 0, fees: [] }
    }
    const paid = payPerson(data, s, [...rs.values()], { person, amount: e.amount, accountId: e.accountId, date: e.date }, today)
    const next = new Map(rs)
    for (const r of paid.debts) next.set(r.id, r)
    const after = owedBy(next.values(), person, today) + (more.get(key) ?? 0)
    if (e.include !== false) rs = next
    const currency = data.accounts.find((a) => a.id === e.accountId)?.currency ?? s.baseCurrency
    return { before, after, over: convert(paid.rest, currency, s.baseCurrency, s.rates), fees: paid.debts.filter((r) => r.clientId) }
  })
}

// --- saving them ------------------------------------------------------------------------------------

interface Batch {
  txs?: Tx[]
  removeTxs?: Tx[]
  lists?: { kind: 'receivables'; item: Receivable }[]
  removes?: { kind: 'receivables'; id: string }[]
}

export interface Plan {
  save: Batch
  undo: Batch
  /** Debts written down. */
  made: Receivable[]
  /** Who paid, what they still owe you, and the charges it paid, from a client. */
  paid: { person: string; left: number; fees: Receivable[] }[]
}

/** All that a set of entries changes at once, and how to take it back. */
export function planEntries(data: AppData, s: Settings, today: ISODate, entries: Entry[], source: TxSource, now = Date.now()): Plan {
  const txs: Tx[] = []
  const made: Receivable[] = []
  const payers = new Map<string, { person: string; fees: Receivable[] }>()
  // Two payments of the same person in one go: the second one finds what the first one left.
  const rs = new Map(data.receivables.map((r) => [r.id, r]))
  const changed = new Set<string>()
  entries.forEach((e, i) => {
    if (!isReady(data, s, e) || !e.amount) return
    const by = { source, at: now + i }
    if (e.owed) {
      const { kind, out, due } = e.owed
      const r: Receivable = {
        id: uid(),
        person: e.owed.person.trim().replace(/\s+/g, ' ').slice(0, 40),
        concept: e.payee.trim().slice(0, 60) || (kind === 'loan' ? 'Préstamo' : ''),
        kind,
        amount: e.amount,
        date: e.date,
        payments: [],
        createdAt: by.at,
      }
      const note = [e.how, e.note, ...e.tags.map((t) => `#${t}`)].filter(Boolean).join(' · ')
      if (note) r.note = note.slice(0, 200)
      if (due && due >= e.date) r.due = due
      if (kind === 'sale' && e.categoryId) r.categoryId = e.categoryId
      if (kind === 'loan' && out && e.accountId) {
        const t = loanTx(data, s, r, e.accountId, undefined, by)
        r.accountId = e.accountId
        r.txId = t.id
        txs.push(t)
      }
      made.push(r)
      return
    }
    const t = draftTx(e, { id: uid(), source, createdAt: by.at })
    if (!t) return
    if (!e.from || e.type !== 'income') {
      txs.push(t)
      return
    }
    const pay = payPerson(data, s, [...rs.values()], { person: e.from, amount: t.amount, accountId: t.accountId, date: t.date }, today, by)
    for (const r of pay.debts) {
      rs.set(r.id, r)
      changed.add(r.id)
    }
    txs.push(...pay.txs.map((x) => (t.tags ? { ...x, tags: t.tags } : x)))
    if (pay.rest > 0) txs.push({ ...t, amount: pay.rest })
    if (pay.debts.length) payers.set(norm(e.from), { person: e.from, fees: [...(payers.get(norm(e.from))?.fees ?? []), ...pay.debts.filter((r) => r.clientId)] })
  })

  const list = (item: Receivable) => ({ kind: 'receivables' as const, item })
  const after = [...changed].map((id) => rs.get(id)!)
  const undone = undoOf(data.receivables, after)
  const all = [...rs.values(), ...made]
  return {
    save: { txs, lists: [...after, ...made].map(list) },
    undo: { removeTxs: txs, lists: undone.lists, removes: [...undone.removes, ...made.map((r) => ({ kind: 'receivables' as const, id: r.id }))] },
    made,
    paid: [...payers.values()].map((p) => ({ ...p, left: owedBy(all, p.person, today) })),
  }
}
