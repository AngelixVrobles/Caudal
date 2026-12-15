// Turns a line like "350 colmado ayer con visa #casa" into a transaction draft.
import type { AppData, Account, Tx } from '../data/types'
import { MERCHANTS, KEYWORDS } from '../data/defaults'
import { parseAmount } from '../lib/money'
import { addDays, daysInMonth, parseISO, toISO, type ISODate } from '../lib/dates'
import { merchantKey, norm, prettyPayee } from '../lib/text'

export interface Parsed {
  raw: string
  amount: number | null
  type: 'expense' | 'income' | 'transfer'
  date: ISODate
  dateFound: boolean
  payee: string
  categoryId?: string
  categorySource?: 'rule' | 'history' | 'business' | 'merchant' | 'keyword' | 'type'
  accountId?: string
  toAccountId?: string
  tags: string[]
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
const STRONG_INCOME = new Set(['cobre', 'recibi', 'ingreso', 'ingresaron', 'depositaron', 'gane', 'vendi', ...SALARY_WORDS])
const TRANSFER_WORDS = new Set(['transferi', 'transferencia', 'transfiere', 'pase', 'movi', 'traspaso', 'traspase', 'mande'])
const EXPENSE_WORDS = new Set(['gaste', 'pague', 'compre', 'cargo', 'gasto', 'pago', 'compra'])
const STOP = new Set([
  'en', 'de', 'del', 'con', 'por', 'para', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'al', 'mi', 'mis', 'y', 'a',
  'que', 'me', 'se', 'lo', 'le', 'su', 'sus', 'pesos', 'peso', 'dolares', 'dolar', 'euros', 'euro', 'soles', 'dop', 'rd', 'rd$', 'us$', '$',
  'usd', 'eur', 'mxn',
  'hoy', 'ayer', 'fue', 'fueron', 'este', 'esta', 'pasado', 'pasada', 'como', 'desde', 'hacia',
])
const GENERIC_ACCOUNT_WORDS = new Set(['cuenta', 'tarjeta', 'de', 'del', 'credito', 'debito', 'mi', 'la', 'el', 'ahorro', 'banco'])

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
}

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
    const next = toks[i + 1]
    if (m[4] || (next && (next.n === 'mil' || next.n === 'k'))) {
      cents *= 1000
      marked = true
      if (!m[4] && next) next.used = true
    }
    if (next && /^(pesos?|dolares?|euros?|soles?|dop|rd\$?|us\$|usd|eur|mxn|bs|lps)$/.test(next.n)) {
      marked = true
      next.used = true
    }
    // "RD$ 500": the symbol on its own, just before the number
    const prev = toks[i - 1]
    if (prev && !prev.used && /^(\$|rd\$?|us\$|€)$/.test(prev.n)) {
      marked = true
      prev.used = true
    }
    hits.push({ idx: i, cents, marked })
  }
  return hits
}

// --- accounts -------------------------------------------------------------------

function accountWords(a: Account): string[] {
  return norm(a.name)
    .split(' ')
    .filter((w) => w.length >= 3 && !GENERIC_ACCOUNT_WORDS.has(w))
}

function findAccounts(toks: Tok[], accounts: Account[]): { id: string; idx: number; role: 'from' | 'to' | 'any' }[] {
  const out: { id: string; idx: number; role: 'from' | 'to' | 'any' }[] = []
  const live = accounts.filter((a) => !a.archived)
  for (let i = 0; i < toks.length; i++) {
    const k = toks[i]
    if (k.used) continue
    let hit: Account | undefined
    for (const a of live) if (accountWords(a).includes(k.n)) hit = a
    if (!hit) {
      if (k.n === 'efectivo' || k.n === 'cash') hit = live.find((a) => a.type === 'cash')
      else if (k.n === 'tarjeta' || k.n === 'credito' || k.n === 'tdc') hit = live.find((a) => a.type === 'credit')
      else if (k.n === 'debito' || k.n === 'tdd') hit = live.find((a) => a.type === 'checking')
      else if (k.n === 'ahorro' || k.n === 'ahorros') hit = live.find((a) => a.type === 'savings')
    }
    if (!hit) continue
    k.used = true
    const startIdx = i
    // swallow "tarjeta de crédito" style tails
    while (toks[i + 1] && !toks[i + 1].used && (GENERIC_ACCOUNT_WORDS.has(toks[i + 1].n) || accountWords(hit).includes(toks[i + 1].n))) {
      if (toks[i + 1].n === 'de' && !toks[i + 2]) break
      toks[i + 1].used = true
      i++
    }
    let role: 'from' | 'to' | 'any' = 'any'
    let j = startIdx - 1
    while (j >= 0 && toks[j].used && GENERIC_ACCOUNT_WORDS.has(toks[j].n)) j--
    const prep = toks[j]
    if (prep && !prep.used) {
      if (prep.n === 'de' || prep.n === 'desde') role = 'from'
      else if (prep.n === 'a' || prep.n === 'al' || prep.n === 'hacia' || prep.n === 'para') role = 'to'
      if (['con', 'en', 'de', 'desde', 'a', 'al', 'hacia', 'para', 'mi'].includes(prep.n)) prep.used = true
    }
    out.push({ id: hit.id, idx: i, role })
  }
  return out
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
  const date = findDate(toks, today)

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
      if (!SALARY_WORDS.has(k.n)) k.used = true
    } else if (EXPENSE_WORDS.has(k.n)) {
      k.used = true
    }
  }
  if (!typeFromWord && toks.some((k) => k.n === 'me') && toks.some((k) => k.n === 'pagaron' || k.n === 'depositaron')) type = 'income'

  const accs = findAccounts(toks, data.accounts)
  const hits = findAmounts(toks)
  let amount: number | null = null
  if (hits.length) {
    const pick = hits.find((h) => h.marked) ?? hits.reduce((a, b) => (b.cents > a.cents ? b : a))
    amount = Math.abs(pick.cents)
    toks[pick.idx].used = true
    if (toks[pick.idx].n.startsWith('-')) type = 'expense'
    for (const h of hits) if (h !== pick && h.cents < 100 * 100 && /^\d{1,2}$/.test(toks[h.idx].n)) toks[h.idx].used = false
  }

  let accountId: string | undefined
  let toAccountId: string | undefined
  if (accs.length >= 2) {
    const from = accs.find((a) => a.role === 'from') ?? accs[0]
    const to = accs.find((a) => a.role === 'to' && a.id !== from.id) ?? accs.find((a) => a.id !== from.id)
    accountId = from.id
    toAccountId = to?.id
    if (toAccountId) type = 'transfer'
  } else if (accs.length === 1) {
    if (type === 'transfer' && accs[0].role === 'to') toAccountId = accs[0].id
    else accountId = accs[0].id
  }
  if (type === 'transfer' && !accountId) accountId = defaultAccount(data, today, 'transfer')
  if (type === 'transfer' && accountId === toAccountId) toAccountId = undefined

  const rest = toks.filter((k) => !k.used)
  const words = rest.map((k) => k.n).filter((n) => n && !STOP.has(n))
  const restText = rest
    .filter((k) => !STOP.has(k.n))
    .map((k) => k.o.replace(/^[+]/, ''))
    .join(' ')
  const merchant = matchMerchant(norm(restText))
  let payee = merchant ? merchant[0] : prettyPayee(restText)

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

  return {
    raw,
    amount,
    type,
    date: date ?? inherit?.date ?? today,
    dateFound: !!date || !!inherit?.dateFound,
    payee,
    categoryId,
    categorySource,
    accountId: accountId ?? (inherit?.type === type ? inherit?.accountId : undefined) ?? defaultAccount(data, today, type),
    toAccountId,
    tags: tags.length ? tags : (inherit?.tags ?? []),
  }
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
