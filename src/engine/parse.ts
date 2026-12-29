// Turns a line like "350 colmado ayer con visa #casa" into a transaction draft.
import type { AppData, Account, AccountType, Tx } from '../data/types'
import { isDebtType, MERCHANTS, KEYWORDS } from '../data/defaults'
import { convert, fmtMoney, parseAmount } from '../lib/money'
import { addDays, daysInMonth, parseISO, toISO, type ISODate } from '../lib/dates'
import { merchantKey, norm, prettyPayee } from '../lib/text'
import { dueAfter, nextDay, prevDay } from './cards'

export interface Parsed {
  raw: string
  /** In the currency of the account it leaves or enters. Null when it was not said, or cannot be worked out. */
  amount: number | null
  type: 'expense' | 'income' | 'transfer'
  date: ISODate
  dateFound: boolean
  payee: string
  categoryId?: string
  categorySource?: 'rule' | 'history' | 'business' | 'merchant' | 'keyword' | 'type'
  accountId?: string
  toAccountId?: string
  /** What arrives, when it was said in the currency of the account it goes to. */
  toAmount?: number
  /** "en 12 cuotas", on a card. */
  months?: number
  note?: string
  /** Said in this currency, and there is no rate to turn it into the account's. */
  noRate?: string
  tags: string[]
  /** The line pays something ("pagué…"): so do its other parts. */
  pays?: boolean
  /** The account it names is what it pays, not what it pays with: the other parts do not take it. */
  settles?: boolean
}

interface Tok {
  o: string
  n: string
  used: boolean
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado']
const MONTHS: Record<string, number> = {
  enero: 0, ene: 0, febrero: 1, feb: 1, marzo: 2, mar: 2, abril: 3, abr: 3, mayo: 4, may: 4, junio: 5, jun: 5,
  julio: 6, jul: 6, agosto: 7, ago: 7, septiembre: 8, setiembre: 8, sep: 8, sept: 8, octubre: 9, oct: 9,
  noviembre: 10, nov: 10, diciembre: 11, dic: 11,
}
const INCOME_WORDS = new Set(['cobre', 'recibi', 'ingreso', 'ingresaron', 'depositaron', 'pagaron', 'gane', 'vendi', 'me'])
/** Pay words: they make a line income and also name its category, so they stay in the text. */
const SALARY_WORDS = new Set(['nomina', 'sueldo', 'salario', 'quincena', 'regalia', 'bonificacion', 'aguinaldo'])
/** Money back, which also names its category. */
const REFUND_WORDS = new Set(['reembolso', 'reintegro', 'cashback'])
const STRONG_INCOME = new Set(['cobre', 'recibi', 'ingreso', 'ingresaron', 'depositaron', 'gane', 'vendi', ...SALARY_WORDS, ...REFUND_WORDS])
const TRANSFER_WORDS = new Set(['transferi', 'transferencia', 'transfiere', 'pase', 'movi', 'traspaso', 'traspase', 'mande'])
const EXPENSE_WORDS = new Set(['gaste', 'pague', 'compre', 'cargo', 'gasto', 'pago', 'compra'])
const BUY_WORDS = new Set(['gaste', 'compre', 'gasto', 'compra', 'cargo'])
/** With a card or a loan named, and nothing bought, they pay it off: money that moves, not a new expense. */
const PAY_WORDS = new Set(['pague', 'pago', 'pagar', 'abone', 'abono', 'abonar', 'salde', 'liquide'])
/** What such a line may also say without meaning anything else: "pagué el mínimo de la visa". */
const PAY_FILL = new Set(['minimo', 'total', 'completo', 'completa', 'todo', 'corte', 'cuota', 'deuda', 'balance', 'mes'])
/** Cash that comes out of an account, and goes into one. */
const CASH_OUT = new Set(['retire', 'retiro', 'saque', 'avance'])
const CASH_IN = new Set(['deposite'])
const CASH_FILL = new Set(['cajero', 'atm', 'cash', 'efectivo', 'dinero', 'cuarto', 'cuartos'])
const STOP = new Set([
  'en', 'de', 'del', 'con', 'por', 'para', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'al', 'mi', 'mis', 'y', 'a',
  'que', 'me', 'se', 'lo', 'le', 'su', 'sus', 'pesos', 'peso', 'dolares', 'dolar', 'euros', 'euro', 'soles', 'dop', 'rd', 'rd$', 'us$', '$',
  'usd', 'eur', 'mxn',
  'hoy', 'ayer', 'fue', 'fueron', 'este', 'esta', 'pasado', 'pasada', 'como', 'desde', 'hacia',
])
const GENERIC_ACCOUNT_WORDS = new Set(['cuenta', 'tarjeta', 'de', 'del', 'credito', 'debito', 'mi', 'la', 'el', 'ahorro', 'banco', 'prestamo'])

function tokenize(s: string): Tok[] {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((o) => ({ o, n: norm(o).replace(/[¿?¡!,;]+$/g, ''), used: false }))
}

// --- dates ------------------------------------------------------------------

function findDate(toks: Tok[], today: ISODate): ISODate | null {
  const t = parseISO(today)
  for (let i = 0; i < toks.length; i++) {
    const k = toks[i]
    if (k.used) continue
    const n = k.n
    const prev = toks[i - 1]
    const markPrev = () => {
      if (prev && !prev.used && (prev.n === 'el' || prev.n === 'este' || prev.n === 'esta' || prev.n === 'dia')) prev.used = true
    }
    if (n === 'hoy') return (k.used = true), today
    if (n === 'ayer') return (k.used = true), addDays(today, -1)
    if (n === 'anteayer' || n === 'antier') return (k.used = true), addDays(today, -2)
    if (n === 'manana' && prev?.n !== 'la' && prev?.n !== 'en') return (k.used = true), addDays(today, 1)
    if (n === 'hace' && toks[i + 1]) {
      const nx = toks[i + 1].n
      const unit = toks[i + 2]?.n ?? ''
      const num = nx === 'un' || nx === 'una' ? 1 : Number(nx)
      if (Number.isFinite(num) && num > 0 && num < 400) {
        if (/^dias?$/.test(unit)) return ((k.used = toks[i + 1].used = toks[i + 2].used = true), addDays(today, -num))
        if (/^semanas?$/.test(unit)) return ((k.used = toks[i + 1].used = toks[i + 2].used = true), addDays(today, -7 * num))
      }
    }
    const wd = WEEKDAYS.indexOf(n)
    if (wd >= 0) {
      k.used = true
      markPrev()
      if (toks[i + 1]?.n === 'pasado') toks[i + 1].used = true
      const diff = (t.getDay() - wd + 7) % 7
      return addDays(today, -diff)
    }
    // 15/12, 15-12, 15/12/2026
    const m = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/.exec(n)
    if (m) {
      const d = Number(m[1])
      const mo = Number(m[2]) - 1
      let y = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : t.getFullYear()
      if (mo >= 0 && mo < 12 && d >= 1 && d <= daysInMonth(y, mo)) {
        if (!m[3] && new Date(y, mo, d, 12).getTime() - t.getTime() > 45 * 86_400_000) y -= 1
        k.used = true
        markPrev()
        return toISO(new Date(y, mo, d, 12))
      }
    }
    // "15 de diciembre", "15 dic"
    if (/^\d{1,2}$/.test(n)) {
      const next = toks[i + 1]
      const after = next?.n === 'de' ? toks[i + 2] : next
      if (after && after.n in MONTHS) {
        const d = Number(n)
        const mo = MONTHS[after.n]
        let y = t.getFullYear()
        if (new Date(y, mo, d, 12).getTime() - t.getTime() > 45 * 86_400_000) y -= 1
        if (d >= 1 && d <= daysInMonth(y, mo)) {
          k.used = true
          after.used = true
          if (next && next !== after) next.used = true
          markPrev()
          return toISO(new Date(y, mo, d, 12))
        }
      }
      // "el 5" / "dia 5"
      if (prev && (prev.n === 'el' || prev.n === 'dia') && !prev.used) {
        const d = Number(n)
        const nextIsMoney = next && /^(k|mil|pesos|dolares|euros)$/.test(next.n)
        if (d >= 1 && d <= 31 && !nextIsMoney) {
          let y = t.getFullYear()
          let mo = t.getMonth()
          if (d > t.getDate()) {
            mo -= 1
            if (mo < 0) {
              mo = 11
              y -= 1
            }
          }
          if (d <= daysInMonth(y, mo)) {
            k.used = true
            prev.used = true
            return toISO(new Date(y, mo, d, 12))
          }
        }
      }
    }
  }
  return null
}

// --- amounts ------------------------------------------------------------------

interface AmountHit {
  idx: number
  cents: number
  marked: boolean
  /** The currency it was said in, when it was. "$" and "pesos" are the account's own. */
  currency?: string
}

const CURRENCY_WORDS: Record<string, string> = {
  'us$': 'USD', usd: 'USD', dolar: 'USD', dolares: 'USD', '€': 'EUR', eur: 'EUR', euro: 'EUR', euros: 'EUR', '£': 'GBP', 'rd$': 'DOP', rd: 'DOP', dop: 'DOP',
}

const UNIT = /^(pesos?|dolar(es)?|euros?|soles?|dop|rd\$?|us\$|usd|eur|mxn|bs|lps)$/
/** "12 dólares", "2 mil pesos": there it is the money, not a word of «Ahorro en dólares». */
const isUnit = (toks: Tok[], i: number) => UNIT.test(toks[i].n) && /^\D?\d[\d.,]*(k|mil)?$|^(mil|k)$/.test(toks[i - 1]?.n ?? '')

function findAmounts(toks: Tok[]): AmountHit[] {
  const hits: AmountHit[] = []
  for (let i = 0; i < toks.length; i++) {
    const k = toks[i]
    if (k.used) continue
    const m = /^(\+|-)?(\$|rd\$|us\$|€|£|s\/)?(\d[\d.,]*)(k|mil)?(\$|€)?$/.exec(k.n)
    if (!m) continue
    let cents = parseAmount(m[3])
    if (cents === null) continue
    let marked = !!(m[2] || m[5])
    let currency = CURRENCY_WORDS[m[2] ?? ''] ?? CURRENCY_WORDS[m[5] ?? '']
    const next = toks[i + 1]
    if (m[4] || (next && (next.n === 'mil' || next.n === 'k'))) {
      cents *= 1000
      marked = true
      if (!m[4] && next) next.used = true
    }
    // "2 mil dólares": the currency comes after the thousands.
    const unit = next?.used ? toks[i + 2] : next
    if (unit && UNIT.test(unit.n)) {
      marked = true
      unit.used = true
      currency ??= CURRENCY_WORDS[unit.n]
    }
    // "RD$ 500": the symbol on its own, just before the number
    const prev = toks[i - 1]
    if (prev && !prev.used && /^(\$|rd\$?|us\$|€)$/.test(prev.n)) {
      marked = true
      prev.used = true
      currency ??= CURRENCY_WORDS[prev.n]
    }
    hits.push({ idx: i, cents, marked, currency })
  }
  return hits
}

// --- accounts -------------------------------------------------------------------

function accountWords(a: Account): string[] {
  return norm(a.name)
    .split(' ')
    .filter((w) => w.length >= 3 && !GENERIC_ACCOUNT_WORDS.has(w))
}

/** Common words for a kind of account: "con la tarjeta", "en efectivo". In "tarjeta de débito" the last one decides. */
const KIND_WORDS: Record<string, AccountType> = {
  efectivo: 'cash', cash: 'cash', tarjeta: 'credit', credito: 'credit', tdc: 'credit', debito: 'checking', tdd: 'checking', ahorro: 'savings', ahorros: 'savings', prestamo: 'loan',
}
const ARTICLES = new Set(['la', 'el', 'mi', 'las', 'los', 'mis'])
type Role = 'from' | 'to' | 'with' | 'in' | 'any'
const ROLES: Record<string, Role> = { de: 'from', desde: 'from', del: 'from', a: 'to', al: 'to', hacia: 'to', para: 'to', con: 'with', en: 'in' }

interface Found {
  id: string
  role: Role
}

/** With several cards, the one that "la tarjeta" alone means: to pay, the one whose payment comes first; to buy, the one used most. */
function likelyCard(data: AppData, cards: Account[], today: ISODate, paying: boolean): Account {
  if (paying) {
    const rank = (a: Account) => {
      const cut = a.cutDay ? prevDay(today, a.cutDay) : addDays(today, -20)
      const paid = data.txs.some((t) => t.type === 'transfer' && t.toAccountId === a.id && t.date > cut)
      return `${paid ? 1 : 0}${!a.dueDay ? '9' : a.cutDay ? dueAfter(cut, a.dueDay) : nextDay(today, a.dueDay)}`
    }
    return cards.reduce((x, y) => (rank(y) < rank(x) ? y : x))
  }
  const since = addDays(today, -90)
  const uses = (a: Account) => data.txs.reduce((n, t) => (t.type === 'expense' && t.accountId === a.id && t.date >= since ? n + 1 : n), 0)
  return cards.reduce((x, y) => (uses(y) > uses(x) ? y : x))
}

/** The accounts a line names, by their own words ("visa", "popular") or by their kind ("tarjeta", "efectivo"). */
function findAccounts(toks: Tok[], data: AppData, today: ISODate, paying: boolean, parts: boolean): Found[] {
  const out: Found[] = []
  // The other currency of a card goes by its main name: which of the two is meant is settled by the currency.
  const live = data.accounts.filter((a) => !a.archived && !a.cardOf)
  const own = new Map(live.map((a) => [a.id, accountWords(a)]))
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].used || isUnit(toks, i)) continue
    let best: { a: Account; end: number; score: number } | undefined
    for (const a of live) {
      const words = own.get(a.id) ?? []
      let end = i
      let names = 0
      let kind: AccountType | undefined
      for (let j = i; j < toks.length && !toks[j].used && !isUnit(toks, j); j++) {
        const n = toks[j].n
        if (words.includes(n)) names++
        else if (KIND_WORDS[n]) kind = KIND_WORDS[n]
        // "tarjeta de crédito", "tarjeta de la popular": only between two words that count.
        else if (j === i || !GENERIC_ACCOUNT_WORDS.has(n)) break
        else continue
        end = j + 1
      }
      // A loan by its kind alone only when the line pays it: "préstamo a Juan" is money that Juan owes.
      const fits = kind === a.type && (kind !== 'loan' || paying)
      if (end === i || (!names && !fits)) continue
      // "popular" can be the account or the card: what is paid is a debt, and only a card takes instalments.
      const score = names * 10 + (fits ? 5 : 0) + (paying ? Number(isDebtType(a.type)) : parts ? Number(a.type === 'credit') : 0)
      if (!best || score > best.score) best = { a, end, score }
    }
    if (!best) {
      // "con tarjeta" and no card to charge: the debit one.
      const debit = toks[i].n === 'tarjeta' && !paying ? live.find((a) => a.type === 'checking') : undefined
      if (!debit) continue
      best = { a: debit, end: i + 1, score: 5 }
    }
    if (best.score <= 6 && best.a.type === 'credit') {
      const cards = live.filter((a) => a.type === 'credit')
      if (cards.length > 1) best.a = likelyCard(data, cards, today, paying)
    }
    for (let j = i; j < best.end; j++) toks[j].used = true
    // What comes before it says which way the money goes: "a la cuenta de ahorro", "con mi visa".
    let j = i - 1
    for (; j >= 0; j--) {
      const n = toks[j].n
      if (ARTICLES.has(n) || n === 'cuenta' || n === 'banco') toks[j].used = true
      else if ((n === 'de' || n === 'en') && (toks[j - 1]?.n === 'cuenta' || toks[j - 1]?.n === 'banco')) toks[j].used = true
      else break
    }
    // "a crédito" is how it was bought, not where the money went.
    const role = j >= 0 && toks[j].n === 'a' && toks[i].n === 'credito' ? 'with' : (j >= 0 && ROLES[toks[j].n]) || 'any'
    if (role !== 'any') toks[j].used = true
    out.push({ id: best.a.id, role })
    i = best.end - 1
  }
  return out
}

/** "en 12 cuotas", "a 6 meses sin intereses": how many parts a purchase is paid in. */
function findMonths(toks: Tok[]): number | undefined {
  for (let i = 0; i + 1 < toks.length; i++) {
    const n = toks[i].n
    const word = toks[i + 1].n
    const prep = toks[i - 1]?.n
    if (!/^\d{1,2}$/.test(n) || !/^(cuotas?|meses|pagos)$/.test(word)) continue
    const said = prep === 'en' || prep === 'a'
    if (Number(n) < 2 || Number(n) > 60 || (!said && !word.startsWith('cuota'))) continue
    toks[i].used = toks[i + 1].used = true
    if (said) toks[i - 1].used = true
    if ((toks[i + 2]?.n === 'sin' || toks[i + 2]?.n === 'con') && /^interes(es)?$/.test(toks[i + 3]?.n ?? '')) toks[i + 2].used = toks[i + 3].used = true
    return Number(n)
  }
  return undefined
}

// --- categories -----------------------------------------------------------------

function matchMerchant(text: string): [string, string] | null {
  const t = ` ${text} `
  for (const [pat, name, cat] of MERCHANTS) if (t.includes(` ${pat} `)) return [name, cat]
  return null
}

/** "pollos", "pollo": one stem, so a word finds a name whatever its number. */
export function stem(w: string): string {
  let s = w
  if (s.length > 3 && s.endsWith('s')) s = s.slice(0, -1)
  // mensualidades → mensualidade → mensualidad
  if (s.length > 5 && s.endsWith('e') && !/[aeiou]e$/.test(s)) s = s.slice(0, -1)
  return s
}

const nameStems = (name: string) =>
  norm(name)
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .map(stem)

/**
 * A category of one of your businesses whose name, or its business's name, you said: "vendí pollos" finds Pollos.
 * A category named in the words wins over the business's first category of that kind.
 */
function businessCategory(data: AppData, type: 'expense' | 'income', words: string[]): { id: string; since: number } | undefined {
  if (!data.businesses.length) return undefined
  const said = new Set(words.map((w) => stem(norm(w))).filter((w) => w.length >= 3))
  if (!said.size) return undefined
  const hit = (name: string) => nameStems(name).some((w) => said.has(w))
  let byBiz: { id: string; since: number } | undefined
  for (const b of data.businesses) {
    if (b.archived) continue
    const cats = data.categories.filter((c) => c.businessId === b.id && c.kind === type && !c.archived).sort((x, y) => x.order - y.order)
    for (const c of cats) if (hit(c.name)) return { id: c.id, since: b.createdAt }
    if (!byBiz && cats.length && hit(b.name)) byBiz = { id: cats[0].id, since: b.createdAt }
  }
  return byBiz
}

export function guessCategory(
  data: AppData,
  payee: string,
  type: 'expense' | 'income',
  words: string[] = norm(payee).split(' '),
): { id?: string; source?: Parsed['categorySource']; rename?: string } {
  const exists = (id: string | undefined) => !!id && data.categories.some((c) => c.id === id && !c.archived && c.kind === type)
  const np = norm(payee)
  for (const r of data.rules) if (r.match && np.includes(r.match) && exists(r.categoryId)) return { id: r.categoryId, source: 'rule', rename: r.rename }
  const key = merchantKey(payee)
  let hist: Tx | undefined
  if (key)
    for (const t of data.txs)
      if (t.type === type && t.categoryId && merchantKey(t.payee) === key && exists(t.categoryId)) {
        hist = t
        break
      }
  const biz = businessCategory(data, type, words)
  // What you chose before wins, unless the business it names came later: then the business takes over.
  const histIsBiz = !!hist && data.categories.some((c) => c.id === hist.categoryId && !!c.businessId && data.businesses.some((b) => b.id === c.businessId))
  if (hist?.categoryId && (!biz || histIsBiz || hist.createdAt >= biz.since)) return { id: hist.categoryId, source: 'history' }
  if (biz) return { id: biz.id, source: 'business' }
  const m = matchMerchant(np)
  if (m && exists(m[1])) return { id: m[1], source: 'merchant' }
  const joined = ` ${words.join(' ')} `
  for (const [kw, cat] of KEYWORDS) if (joined.includes(` ${kw} `) && exists(cat)) return { id: cat, source: 'keyword' }
  return {}
}

/**
 * The account a new movement most likely belongs to: the one used most for that kind of movement in the
 * last weeks. Income never lands on a card or a loan by default.
 */
export function defaultAccount(data: AppData, today: ISODate, type: 'expense' | 'income' | 'transfer' = 'expense'): string | undefined {
  const live = data.accounts.filter((a) => !a.archived)
  const owes = (id: string) => {
    const a = live.find((x) => x.id === id)
    return !a || a.type === 'credit' || a.type === 'loan'
  }
  const since = addDays(today, type === 'expense' ? -45 : -100)
  const count = new Map<string, number>()
  for (const t of data.txs) {
    if (t.date < since) break
    if (t.type === type) count.set(t.accountId, (count.get(t.accountId) ?? 0) + 1)
  }
  let best: string | undefined
  let bestN = 0
  for (const [id, n] of count) {
    if (type !== 'expense' && owes(id)) continue
    if (n > bestN && live.some((a) => a.id === id)) ((best = id), (bestN = n))
  }
  if (best) return best
  if (type !== 'expense') return live.find((a) => a.liquid && !owes(a.id))?.id ?? live.find((a) => !owes(a.id))?.id ?? live[0]?.id
  return live.find((a) => a.liquid)?.id ?? live[0]?.id
}

// --- main -------------------------------------------------------------------------

export function parseOne(raw: string, data: AppData, today: ISODate, inherit?: Partial<Parsed>): Parsed {
  const toks = tokenize(raw)
  const tags: string[] = []
  for (const k of toks)
    if (k.o.startsWith('#') && k.o.length > 1) {
      tags.push(k.o.slice(1))
      k.used = true
    }

  let type: Parsed['type'] = 'expense'
  let typeFromWord = false
  if (toks[0]?.o.startsWith('+')) {
    type = 'income'
    typeFromWord = true
  }
  let months = findMonths(toks)
  const date = findDate(toks, today)

  const payWord = toks.find((k) => !k.used && PAY_WORDS.has(k.n))
  const pays = !!payWord || !!inherit?.pays
  const bought = toks.some((k) => BUY_WORDS.has(k.n))
  const cashOut = toks.find((k) => !k.used && CASH_OUT.has(k.n))
  const cashIn = toks.find((k) => !k.used && CASH_IN.has(k.n))
  for (const k of toks) {
    if (k.used) continue
    if (TRANSFER_WORDS.has(k.n)) {
      type = 'transfer'
      typeFromWord = true
      k.used = true
    } else if (STRONG_INCOME.has(k.n) || (INCOME_WORDS.has(k.n) && k.n !== 'me')) {
      if (type !== 'transfer') {
        type = 'income'
        typeFromWord = true
      }
      if (!SALARY_WORDS.has(k.n) && !REFUND_WORDS.has(k.n)) k.used = true
    } else if (EXPENSE_WORDS.has(k.n)) {
      k.used = true
    }
  }
  if (!typeFromWord && toks.some((k) => k.n === 'me') && toks.some((k) => k.n === 'pagaron' || k.n === 'depositaron')) type = 'income'

  const accs = findAccounts(toks, data, today, pays && type !== 'income', !!months)
  const hits = findAmounts(toks)
  let amount: number | null = null
  let said: string | undefined
  if (hits.length) {
    const pick = hits.find((h) => h.marked) ?? hits.reduce((a, b) => (b.cents > a.cents ? b : a))
    amount = Math.abs(pick.cents)
    said = pick.currency
    toks[pick.idx].used = true
    if (toks[pick.idx].n.startsWith('-')) type = 'expense'
    for (const h of hits) if (h !== pick && h.cents < 100 * 100 && /^\d{1,2}$/.test(toks[h.idx].n)) toks[h.idx].used = false
  }

  const acc = (id: string | undefined) => data.accounts.find((a) => a.id === id)
  const owes = (f: Found) => isDebtType(acc(f.id)?.type ?? 'cash')
  /** Whether the line says something else besides these words: a shop, a thing. */
  const alone = (fill?: Set<string>) => toks.every((k) => k.used || !k.n || STOP.has(k.n) || k === payWord || k === cashOut || k === cashIn || fill?.has(k.n))
  const useUp = (fill: Set<string>) => {
    for (const k of toks) if (k === payWord || k === cashOut || k === cashIn || fill.has(k.n)) k.used = true
  }
  /** Where the money for a transfer usually comes from, leaving one account out. */
  const source = (not?: string) => defaultAccount({ ...data, accounts: data.accounts.filter((a) => a.id !== not) }, today, 'transfer')

  let accountId: string | undefined
  let toAccountId: string | undefined
  let name = ''
  const cash = data.accounts.find((a) => a.type === 'cash' && !a.archived)
  const debt = type === 'income' || bought ? undefined : accs.find((f) => owes(f) && f.role !== 'with' && (pays || f.role === 'to'))
  const notCash = accs.find((f) => f.id !== cash?.id)
  if (debt && alone(PAY_FILL)) {
    // "pagué la visa 5000", "5000 a la tarjeta": it pays what is owed. It was spent the day of the purchase.
    type = 'transfer'
    useUp(PAY_FILL)
    toAccountId = debt.id
    accountId = accs.find((f) => f !== debt && !owes(f))?.id
    name = `Pago de ${acc(debt.id)?.name ?? 'tarjeta'}`
  } else if (cash && type !== 'income' && (cashOut || cashIn) && alone(CASH_FILL) && (notCash || source(cash.id))) {
    // "retiré 2000", "deposité 5000 en el popular": the same money, in another place.
    type = 'transfer'
    const bank = notCash?.id ?? source(cash.id)
    ;[accountId, toAccountId] = cashIn ? [cash.id, bank] : [bank, cash.id]
    name = cashIn ? 'Depósito' : cashOut?.n === 'avance' ? 'Avance de efectivo' : 'Retiro de efectivo'
    useUp(CASH_FILL)
  } else if (accs.length >= 2) {
    // Paying two cards in one line takes nothing out of either.
    const from = accs.find((a) => a.role === 'from' || a.role === 'with') ?? accs.find((a) => !pays || !owes(a))
    const to = accs.find((a) => a.role === 'to' && a.id !== from?.id) ?? accs.find((a) => a.id !== from?.id)
    accountId = from?.id
    toAccountId = to?.id
    if (toAccountId) type = 'transfer'
  } else if (accs.length === 1) {
    // "5000 al ahorro", and nothing else: it goes from one account to another.
    if (accs[0].role === 'to' && (type === 'transfer' || (type === 'expense' && !bought && alone()))) {
      type = 'transfer'
      toAccountId = accs[0].id
    } else accountId = accs[0].id
  }

  const rest = toks.filter((k) => !k.used)
  const words = rest.map((k) => k.n).filter((n) => n && !STOP.has(n))
  const restText = rest
    .filter((k) => !STOP.has(k.n))
    .map((k) => k.o.replace(/^[+]/, ''))
    .join(' ')
  const merchant = matchMerchant(norm(restText))
  let payee = name || (merchant ? merchant[0] : prettyPayee(restText))

  let categoryId: string | undefined
  let categorySource: Parsed['categorySource']
  if (type !== 'transfer') {
    const g = guessCategory(data, payee || words.join(' '), type, words)
    categoryId = g.id
    categorySource = g.source
    if (g.rename) payee = g.rename
    if (!categoryId && type === 'income' && data.categories.some((c) => c.id === 'otros_ingresos')) {
      categoryId = words.some((w) => SALARY_WORDS.has(w)) && data.categories.some((c) => c.id === 'salario') ? 'salario' : 'otros_ingresos'
      categorySource = 'type'
    }
  }
  if (!payee) {
    if (type === 'transfer') payee = 'Transferencia'
    else if (categoryId) payee = data.categories.find((c) => c.id === categoryId)?.name ?? ''
  }

  // --- the account, when it was not named, and the currency ---
  const live = data.accounts.filter((a) => !a.archived)
  /** The same card in the currency that was said, when it has one. */
  const sideIn = (id: string, cur: string) => {
    const a = acc(id)
    const main = a?.cardOf ?? id
    return a?.currency === cur ? id : (live.find((x) => x.currency === cur && (x.id === main || x.cardOf === main))?.id ?? id)
  }
  if (!accountId && inherit?.type === type && !inherit.settles) accountId = inherit.accountId
  if (!accountId && type === 'expense' && months) {
    const cards = live.filter((a) => a.type === 'credit' && !a.cardOf)
    if (cards.length) accountId = likelyCard(data, cards, today, false).id
  }
  if (!accountId && type !== 'transfer' && said && live.some((a) => a.currency === said)) {
    const same = live.filter((a) => a.currency === said)
    const used = data.txs.find((t) => t.type === type && same.some((a) => a.id === t.accountId))
    accountId = used?.accountId ?? (type === 'expense' ? same.find((a) => a.type === 'credit')?.id : undefined) ?? defaultAccount({ ...data, accounts: same }, today, type)
  }
  accountId ??= type === 'transfer' ? source(toAccountId) : defaultAccount(data, today, type)
  if (said && accountId) accountId = sideIn(accountId, said)
  if (said && toAccountId) toAccountId = sideIn(toAccountId, said)
  if (type === 'transfer' && accountId === toAccountId) toAccountId = undefined

  const s = data.settings
  let toAmount: number | undefined
  let note: string | undefined
  let noRate: string | undefined
  const cur = acc(accountId)?.currency
  if (s && said && cur && amount && said !== cur) {
    // "42 dólares" on an account in pesos is not 42 pesos.
    const known = (c: string) => c === s.baseCurrency || !!s.rates[c]
    if (type === 'transfer' && acc(toAccountId)?.currency === said) toAmount = amount
    else note = fmtMoney(amount, said, s.locale)
    if (known(said) && known(cur)) {
      const base = convert(amount, said, s.baseCurrency, s.rates)
      amount = cur === s.baseCurrency ? base : Math.round(base / s.rates[cur])
    } else {
      amount = null
      noRate = said
    }
  }
  if (months && (type !== 'expense' || acc(accountId)?.type !== 'credit')) {
    if (type === 'expense') note = [note, `En ${months} cuotas`].filter(Boolean).join(' · ')
    months = undefined
  }

  const out: Parsed = {
    raw,
    amount,
    type,
    date: date ?? inherit?.date ?? today,
    dateFound: !!date || !!inherit?.dateFound,
    payee,
    categoryId,
    categorySource,
    accountId,
    toAccountId,
    tags: tags.length ? tags : (inherit?.tags ?? []),
  }
  if (toAmount) out.toAmount = toAmount
  if (months) out.months = months
  if (note) out.note = note
  if (noRate) out.noRate = noRate
  if (pays) out.pays = true
  if (debt && type === 'expense') out.settles = true
  return out
}

/** The movement a line becomes. Null while something is missing. */
export function draftTx(p: Pick<Parsed, 'amount' | 'type' | 'date' | 'payee' | 'categoryId' | 'accountId' | 'toAccountId' | 'toAmount' | 'months' | 'note' | 'tags'>, rest: Pick<Tx, 'id' | 'source' | 'createdAt'>): Tx | null {
  if (!p.amount || p.amount <= 0 || !p.accountId || (p.type === 'transfer' && (!p.toAccountId || p.toAccountId === p.accountId))) return null
  const t: Tx = { ...rest, date: p.date, amount: p.amount, type: p.type, accountId: p.accountId, payee: p.payee.trim() || (p.type === 'transfer' ? 'Transferencia' : 'Movimiento') }
  if (p.type === 'transfer') {
    t.toAccountId = p.toAccountId
    if (p.toAmount) t.toAmount = p.toAmount
  } else {
    if (p.categoryId) t.categoryId = p.categoryId
    if (p.type === 'expense' && p.months) t.months = p.months
  }
  if (p.note) t.note = p.note
  if (p.tags.length) t.tags = p.tags
  return t
}

/** "200 súper y 50 gasolina ayer" → two drafts sharing the date. */
export function parseMany(raw: string, data: AppData, today: ISODate): Parsed[] {
  const text = raw.trim()
  if (!text) return []
  const whole = parseOne(text, data, today)
  // A comma between digits is a thousands separator (2,350), not a new item.
  const parts = text.split(/\s+y\s+|\s*[;\n]\s*|\s*(?<!\d),\s*|\s*,(?!\d)\s*|\s+e\s+(?=\d)/i).filter((p) => p.trim())
  const withNumbers = parts.filter((p) => /\d/.test(p))
  if (parts.length >= 2 && withNumbers.length === parts.length) {
    const items = parts.map((p) => parseOne(p, data, today, whole))
    if (items.every((i) => i.amount)) return items
  }
  return [whole]
}
