// Turns a line like "350 colmado ayer con visa #casa" into a transaction draft.
import type { AppData, Account, AccountType, Client, Receivable, Tx } from '../data/types'
import { isDebtType, MERCHANTS, KEYWORDS } from '../data/defaults'
import { exchange, fmtMoney, fmtNumber, parseAmount } from '../lib/money'
import { addDays, addMonths, daysInMonth, parseISO, toISO, type ISODate } from '../lib/dates'
import { figures } from '../lib/numberWords'
import { merchantKey, norm, prettyPayee } from '../lib/text'
import { dueAfter, nextDay, prevDay } from './cards'
import { covers, FEE_STEP, feeQueue, leftIn, MAX_MONTHS } from './clients'
import { isOpen, knownPeople, leftOf } from './owed'

/** Sold on credit or lent: money someone owes you. It is not a movement, it goes to «Me deben». */
export interface OwedSaid {
  kind: Receivable['kind']
  person: string
  /** Lent now, out of one of your accounts. "Me debe 2000 que le presté" left some other day. */
  out: boolean
  /** When they said they would pay: "para el viernes". */
  due?: ISODate
  /** "Juan me pagó 500 y me debe 3000": what is left of a debt you already have, not one more. */
  again?: boolean
}

export interface Parsed {
  raw: string
  /** In the currency of the account it leaves or enters. Null when it was not said, or cannot be worked out. */
  amount: number | null
  /** How the amount was worked out: "20 × RD$350", "US$42". */
  how?: string
  /** What is missing to work it out: "vendí 20 pollos" does not say at how much. */
  missing?: string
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
  /** The amount as it was said, when it was with its currency: "42 dólares". */
  said?: { cents: number; currency: string }
  /** Said in this currency, and there is no rate to turn it into the account's. */
  noRate?: string
  tags: string[]
  /** The line pays something ("pagué…"): so do its other parts. */
  pays?: boolean
  /** The account it names is what it pays, not what it pays with: the other parts do not take it. */
  settles?: boolean
  /** A verb or a sign said which way the money goes: the next part of the line goes on with it. */
  told?: boolean
  /** Someone paid you, or you collected: so does the next part, unless it says otherwise. */
  got?: boolean
  owed?: OwedSaid
  /** Whose debt this pays, or whose fee: their name in «Me deben» or in «Mensualidades». */
  from?: string
  /** What you owe: bought on credit and not paid yet, or borrowed, so it has to go back. */
  owing?: 'unpaid' | 'borrowed'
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
/** "Cobré", "vendí", "me depositaron": money comes in. */
const INCOME_VERBS = new Set(['cobre', 'cobramos', 'recibi', 'recibimos', 'ingreso', 'ingresaron', 'entro', 'entraron', 'depositaron', 'pagaron', 'gane', 'ganamos', 'vendi', 'vendimos'])
/** With "me" before, someone gives it to you: "me pagó Juan", "Luis me abonó", "me lo mandó mi hermana". */
const GIVEN = new Set([
  'pago', 'pagaron', 'abono', 'abonaron', 'deposito', 'depositaron', 'transfirio', 'transfirieron', 'mando', 'mandaron', 'envio', 'enviaron',
  'dio', 'dieron', 'devolvio', 'devolvieron', 'entrego', 'entregaron', 'saldo', 'saldaron', 'liquido', 'adelanto', 'adelantaron',
  'regalo', 'regalaron', 'presto', 'prestaron', 'cayo', 'cayeron', 'entro', 'entraron',
])
/** These say it only with one of the nouns after them: "me hicieron un depósito", but "me llegó la luz" is a bill. */
const ARRIVED = new Set(['hizo', 'hicieron', 'llego', 'llegaron'])
const MONEY_NOUNS = new Set(['deposito', 'transferencia', 'pago', 'abono', 'giro', 'envio', 'dinero', 'cuartos'])
/** Nouns that make a line income and also name its category, so they stay in the text. */
const SALARY_WORDS = new Set(['nomina', 'sueldo', 'salario', 'quincena', 'regalia', 'bonificacion', 'aguinaldo', 'bono', 'incentivo'])
const INCOME_NOUNS = new Set([
  ...SALARY_WORDS, 'reembolso', 'reintegro', 'cashback', 'venta', 'ventas', 'remesa', 'remesas', 'dividendos', 'rendimiento', 'rendimientos', 'premio',
  'ganancia', 'ganancias', 'ingresos',
])
/** What you did with your money: after one of these, "nómina" or "venta" is what you paid. */
const SPENT = new Set(['gaste', 'gastamos', 'pague', 'pagamos', 'compre', 'compramos'])
const SOLD = new Set(['vendi', 'vendimos', 'fie'])
/** "Cobro del banco": there it is the bank that charges. */
const BANK_WORDS = new Set(['banco', 'comision', 'cargo', 'manejo', 'mora', 'interes', 'intereses', 'impuesto', 'cobraron'])
/** Put aside: it goes to your savings, or to the account it names. */
const SAVED = new Set(['ahorre', 'guarde', 'meti'])
const MOVE_VERBS = new Set(['transferi', 'transfiere', 'pase', 'movi', 'traspase', 'mande', ...SAVED])
const MOVE_NOUNS = new Set(['transferencia', 'traspaso'])
const EXPENSE_WORDS = new Set(['gaste', 'gastamos', 'pague', 'pagamos', 'compre', 'compramos', 'cargo', 'gasto', 'pago', 'compra'])
const BUY_WORDS = new Set(['gaste', 'compre', 'gasto', 'compra', 'cargo'])
/** With a card or a loan named, and nothing bought, they pay it off: money that moves, not a new expense. */
const PAY_WORDS = new Set(['pague', 'pago', 'pagar', 'abone', 'abono', 'abonar', 'salde', 'liquide'])
/** What such a line may also say without meaning anything else: "pagué el mínimo de la visa". */
const PAY_FILL = new Set(['minimo', 'total', 'completo', 'completa', 'todo', 'corte', 'cuota', 'letra', 'mensualidad', 'prestamo', 'deuda', 'balance', 'mes'])
/** Cash that comes out of an account, and goes into one. */
const CASH_OUT = new Set(['retire', 'retiro', 'saque', 'avance'])
const CASH_IN = new Set(['deposite', 'deposito', 'ingrese'])
const CASH_FILL = new Set(['cajero', 'atm', 'cash', 'efectivo', 'dinero', 'cuarto', 'cuartos', 'hice'])
/** Verbs that say nothing about what it was: "me costó 750 la comida", "le di 500 a mi hijo". */
const FILL_VERBS = new Set(['costo', 'costaron', 'salio', 'salieron', 'llego', 'llegaron', 'cayo', 'cayeron', 'debia', 'debian'])
const STOP = new Set([
  'en', 'de', 'del', 'con', 'por', 'para', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'al', 'mi', 'mis', 'y', 'a',
  'que', 'me', 'se', 'lo', 'le', 'su', 'sus', 'pesos', 'peso', 'dolares', 'dolar', 'euros', 'euro', 'soles', 'dop', 'rd', 'rd$', 'us$', '$',
  'usd', 'eur', 'mxn',
  'hoy', 'ayer', 'fue', 'fueron', 'este', 'esta', 'pasado', 'pasada', 'como', 'desde', 'hacia', 'nos', 'les', 'total',
])
const ARTICLES = new Set(['la', 'el', 'mi', 'las', 'los', 'mis'])
const GENERIC_ACCOUNT_WORDS = new Set(['cuenta', 'tarjeta', 'de', 'del', 'credito', 'debito', 'mi', 'la', 'el', 'ahorro', 'banco', 'prestamo'])

/** What was typed, as a name: "mensualidad Pedro" is «Mensualidad Pedro», and «iPhone» stays. */
const tidy = (s: string) => prettyPayee(s).replace(/(^|\s)(\p{Ll})(?=\p{Ll}*(\s|$))/gu, (_m, gap: string, c: string) => gap + c.toLocaleUpperCase())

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
        // "tubo de 1/2", "3/4 de libra": a fraction, unless that day was a short while ago.
        const fraction = !m[3] && d % 2 === 1 && [2, 4, 8].includes(mo + 1) && d < mo + 1
        if (fraction && t.getTime() - new Date(y, mo, d, 12).getTime() > 45 * 86_400_000) continue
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
        // "en la 27 de Febrero" is an avenue.
        if (prev && /^(la|av\.?|avenida|calle)$/.test(prev.n)) continue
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

/** A day still to come: "el viernes", "el 15", "la quincena", "fin de mes", "15 días", "la semana que viene". */
function dayAhead(toks: Tok[], at: number, today: ISODate): { date: ISODate; end: number } | undefined {
  const t = parseISO(today)
  const [y, mo, day] = [t.getFullYear(), t.getMonth(), t.getDate()]
  const w = (i: number) => (toks[i]?.used ? '' : (toks[i]?.n ?? ''))
  let i = at
  while (/^(el|la|del|este|esta|dia|en|proxim[oa])$/.test(w(i))) i++
  const n = w(i)
  const on = (d: number, months = 0) => {
    const m = new Date(y, mo + months, 1, 12)
    return toISO(new Date(m.getFullYear(), m.getMonth(), Math.min(d, daysInMonth(m.getFullYear(), m.getMonth())), 12))
  }
  /** Past "que viene" or "próximo". */
  const past = (end: number) => (w(end + 1) === 'que' && w(end + 2) === 'viene' ? end + 2 : /^(proxim[oa]|entrante)$/.test(w(end + 1)) ? end + 1 : end)
  if (n === 'hoy') return { date: today, end: i }
  if (n === 'manana') return { date: addDays(today, 1), end: i }
  if (n === 'pasado' && w(i + 1) === 'manana') return { date: addDays(today, 2), end: i + 1 }
  const wd = WEEKDAYS.indexOf(n)
  if (wd >= 0) return { date: addDays(today, ((wd - t.getDay() + 6) % 7) + 1), end: past(i) }
  if (n === 'semana') return { date: addDays(today, 7), end: past(i) }
  if (n === 'mes' && (past(i) > i || /^proxim/.test(w(i - 1)))) return { date: addMonths(today, 1), end: past(i) }
  // Payday is the 15th and the 30th.
  const pay = Math.min(30, daysInMonth(y, mo))
  if (n === 'quincena') return { date: day < 15 ? on(15) : day < pay ? on(pay) : on(15, 1), end: past(i) }
  if (/^(fin|fines|final|finales)$/.test(n) && w(i + 1) === 'de' && w(i + 2) === 'mes') return { date: on(31), end: i + 2 }
  const m = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/.exec(n)
  const num = m ? Number(m[1]) : /^una?$/.test(n) ? 1 : /^\d{1,3}$/.test(n) ? Number(n) : 0
  if (!num) return undefined
  const unit = w(i + 1)
  if (!m && /^dias?$/.test(unit)) return { date: addDays(today, num), end: i + 1 }
  if (!m && /^semanas?$/.test(unit)) return { date: addDays(today, 7 * num), end: i + 1 }
  if (!m && /^mes(es)?$/.test(unit)) return { date: addMonths(today, num), end: i + 1 }
  if (num > 31 || /^una?$/.test(n)) return undefined
  const of = unit === 'de' ? i + 2 : i + 1
  const month = m ? Number(m[2]) - 1 : (MONTHS[w(of)] ?? -1)
  if (month >= 0 && month < 12) {
    const year = m?.[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : month < mo || (month === mo && num < day) ? y + 1 : y
    return num <= daysInMonth(year, month) ? { date: toISO(new Date(year, month, num, 12)), end: m ? i : of } : undefined
  }
  // "Para 3 personas" is not a day; "para el 3" is.
  return !m && /^(el|del|dia)$/.test(w(i - 1)) ? { date: on(num, num > day ? 0 : 1), end: i } : undefined
}

const WILL_PAY = /^(para|hasta|vence|pag(a|an|ara|aran|ar(me|lo|melo)?)|dev(uelv|olv)[a-z]+)$/
/** "Para el viernes", "me paga el 15", "hasta fin de mes": when someone who owes you will pay. */
function findDue(toks: Tok[], today: ISODate): ISODate | undefined {
  let due: ISODate | undefined
  const says = (i: number) => !toks[i]?.used && WILL_PAY.test(toks[i]?.n ?? '')
  for (let i = 0; i < toks.length; i++) {
    if (!says(i)) continue
    // "Para pagar en dos semanas", "hasta antes del 15".
    let from = i + 1
    while (says(from) || /^(antes|me|lo)$/.test(toks[from]?.n ?? '')) from++
    const ahead = dayAhead(toks, from, today)
    if (!ahead) continue
    for (let k = i; k <= ahead.end; k++) toks[k].used = true
    // The first one is the line's: the others belong to its other parts.
    due ??= ahead.date
    i = ahead.end
  }
  return due
}

/** "Almuerzo a las 2", "a la 1:30 pm": when it was says nothing about the money. */
function dropTime(toks: Tok[]) {
  for (let i = 0; i + 2 < toks.length; i++) {
    const m = toks[i].n === 'a' && /^las?$/.test(toks[i + 1].n) ? /^(\d{1,2})(:\d\d)?(am|pm)?$/.exec(toks[i + 2].n) : null
    if (!m || Number(m[1]) > 24) continue
    toks[i].used = toks[i + 1].used = toks[i + 2].used = true
    if (toks[i + 3]?.n === 'y' && /^(media|cuarto)$/.test(toks[i + 4]?.n ?? '')) toks[i + 3].used = toks[i + 4].used = true
    else if (/^[ap]\.?m\.?$/.test(toks[i + 3]?.n ?? '')) toks[i + 3].used = true
  }
}

// --- amounts ------------------------------------------------------------------

interface AmountHit {
  idx: number
  /** The last word of the figure: "350 pesos". */
  end: number
  cents: number
  marked: boolean
  /** Said as money, with a symbol or a currency: it cannot be how many. */
  money: boolean
  /** The currency it was said in, when it was. "$" and "pesos" are the account's own. */
  currency?: string
}

const CURRENCY_WORDS: Record<string, string> = {
  'us$': 'USD', usd: 'USD', dolar: 'USD', dolares: 'USD', '€': 'EUR', eur: 'EUR', euro: 'EUR', euros: 'EUR', '£': 'GBP', 'rd$': 'DOP', rd: 'DOP', dop: 'DOP',
}

const CURRENCY_NAMES: Record<string, string> = { USD: 'dólares', EUR: 'euros', GBP: 'libras', DOP: 'pesos' }
const SYMBOL = /^(\$|rd\$?|us\$|€)$/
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
    let money = !!(m[2] || m[5])
    let currency = CURRENCY_WORDS[m[2] ?? ''] ?? CURRENCY_WORDS[m[5] ?? '']
    let end = i
    if (m[4]) cents *= 1000
    const unit = toks[i + 1]
    if (unit && !unit.used && UNIT.test(unit.n)) {
      money = true
      unit.used = true
      end = i + 1
      currency ??= CURRENCY_WORDS[unit.n]
    }
    // "RD$ 500": the symbol on its own, just before the number
    const prev = toks[i - 1]
    if (prev && !prev.used && SYMBOL.test(prev.n)) {
      money = true
      prev.used = true
      currency ??= CURRENCY_WORDS[prev.n]
    }
    hits.push({ idx: i, end, cents, marked: money || !!m[4], money, currency })
  }
  return hits
}

// --- how many, and at how much ------------------------------------------------------

/** What a line comes to: the total that was said, or how many times each. */
interface Total {
  /** Null when it says how many but not at how much, or the other way round. */
  cents: number | null
  currency?: string
  /** "20 × RD$350", "300 a RD$2,500 el ciento", or "US$100 a RD$61" when what was counted is money of another country. */
  by?: { many: number[]; each: number; per?: string; of?: string }
  missing?: string
}

const CROSS = /^[x×*]$/
/** "5x1850", in one word. */
const GLUED = /^(\d[\d.,]*)[x×*]((?:rd\$|us\$|\$)?\d[\d.,]*)$/
/** What things are counted or weighed in, by their stem: "a 75 la libra", "1850 el saco". */
const MEASURES = new Set([
  'libra', 'kilo', 'onza', 'quintal', 'arroba', 'litro', 'galon', 'metro', 'vara', 'tarea', 'saco', 'funda', 'caja', 'carton', 'paquete', 'bandeja',
  'huacal', 'lata', 'botella', 'racimo', 'par', 'docena', 'ciento', 'millar', 'unidad', 'cabeza', 'persona', 'pieza', 'hora', 'dia', 'noche', 'semana', 'quincena', 'mes',
])
const SHORT_MEASURES: Record<string, string> = {
  lb: 'libra', lbs: 'libra', kg: 'kilo', kgs: 'kilo', qq: 'quintal', lt: 'litro', lts: 'litro', gl: 'galon', gls: 'galon', mt: 'metro', mts: 'metro',
  doc: 'docena', und: 'unidad', uds: 'unidad', ud: 'unidad', meses: 'mes',
}
const measure = (w: string) => SHORT_MEASURES[w] ?? stem(w)
/** A price for so many: "a 2500 el ciento". */
const PER: Record<string, number> = { docena: 12, ciento: 100, millar: 1000 }
/** A price for each of whatever was counted. */
const EACH_ONE = new Set(['unidad', 'cabeza', 'persona', 'pieza'])
/** Time multiplies what was counted: 2 workers, 3 days, at 1200 a day. */
const TIME = new Set(['hora', 'dia', 'noche', 'semana', 'quincena', 'mes'])

const isNoun = (k: Tok | undefined) => !!k && !k.used && /^[a-zñ][a-zñ.]+$/.test(k.n) && !STOP.has(k.n)
const isPlural = (k: Tok | undefined) => isNoun(k) && (/[a-zñ]{3}s$/.test(k!.n) || !!SHORT_MEASURES[k!.n])

/** "c/u", "cada uno", "la libra": what comes after the price of each one, with the measure it names. */
function eachAt(toks: Tok[], i: number): { end: number; unit?: string } | undefined {
  const a = toks[i]?.n ?? ''
  const b = toks[i + 1]?.n ?? ''
  if (/^(c\/u|c\/una|cu|c\.u\.?)$/.test(a)) return { end: i }
  if (a === 'cada' && /^[a-zñ]+$/.test(b)) return /^un[oa]?$/.test(b) ? { end: i + 1 } : { end: i + 1, unit: measure(b) }
  if (/^(la|el|por|x)$/.test(a) && MEASURES.has(measure(b))) return { end: i + 1, unit: measure(b) }
  return undefined
}

/** "20 pollos a 350", "5 x 1850", "3 mensualidades de 2500": the price of one is not what you paid. */
function byEach(toks: Tok[], hits: AmountHit[], base: string): Total | undefined {
  const use = (from: number, to: number) => {
    for (let i = from; i <= to; i++) toks[i].used = true
  }
  const after = (h: AmountHit) => toks[h.end + 1]
  for (const p of hits) {
    // The word before the price, past its "RD$".
    let b = p.idx - 1
    if (toks[b]?.used && SYMBOL.test(toks[b].n)) b--
    const lead = toks[b]?.used ? '' : (toks[b]?.n ?? '')
    const each = eachAt(toks, p.end + 1)
    const at = (lead === 'a' || lead === '@') && !isPlural(after(p))
    const cross = CROSS.test(lead)
    if (!at && !each && !cross && lead !== 'de') continue

    const others = hits.filter((h) => h !== p)
    // "Vendí 100 dólares a 61": at how much each was changed.
    const fx = at && !each && (p.currency ?? base) === base ? others.find((h) => h.currency && h.currency !== base) : undefined
    if (fx) {
      use(b, p.end)
      use(fx.idx, fx.end)
      return { cents: Math.round((fx.cents / 100) * p.cents), currency: base, by: { many: [fx.cents / 100], each: p.cents, of: fx.currency } }
    }
    /** How many: "20 pollos", "100 libras". A number on its own, or before one thing, only when it cannot be the money. */
    const counts = (h: AmountHit) => {
      if (h.money || !h.cents) return false
      if (isPlural(after(h))) return true
      const said = toks[h.idx - 1]
      // "cocos 300 a 25". But "pollos 7000 a 350" says what they came to.
      if (h.end + 1 === b && isPlural(said) && !(h.cents >= 1000_00 && h.cents % p.cents === 0)) return true
      return (h.cents < p.cents || SOLD.has(said?.n ?? '')) && (isNoun(after(h)) || h.end + 1 === b)
    }
    let q: AmountHit | undefined
    let more: AmountHit | undefined
    let per: string | undefined
    if (cross) q = others.find((h) => !(h.money && p.money) && (h.end === b - 1 || (h.end === b - 2 && isNoun(toks[b - 1]))))
    else if (at || each) {
      const said = others.filter(counts)
      q = said.find((h) => h.idx < p.idx) ?? (each ? said[0] : undefined)
      const unit = each?.unit
      const inUnit = unit ? said.find((h) => measure(after(h).n) === unit) : undefined
      if (unit && inUnit && inUnit !== q) {
        // "20 pollos de 5 libras a 75 la libra" weigh 100; in "20 pollos, 98 libras" the weight is all of them.
        if (toks[inUnit.idx - 1]?.n === 'de' || TIME.has(unit)) more = inUnit
        else q = inUnit
      } else if (unit && !inUnit && PER[unit]) per = unit
      else if (unit && !inUnit && !EACH_ONE.has(unit) && !TIME.has(unit)) q = undefined
    } else if (hits.length === 2 && !isPlural(after(p))) {
      // "3 mensualidades de 2500"
      q = others.find((h) => !h.money && h.cents < p.cents && h.end + 2 === b && isPlural(toks[b - 1]))
    }
    if (!q && !at && !each) continue

    // The total was said too: "20 pollos a 350, 7000", "1500 de gasolina a 290 el galón".
    const total = others.filter((h) => h !== q && h !== more && h.cents >= p.cents).sort((x, y) => y.cents - x.cents)[0]
    if (!q && !total && !each) continue
    const words = each ? toks.slice(p.end + 1, each.end + 1).map((k) => k.o) : []
    if (at || each || total) use(at ? b : p.idx, each?.end ?? p.end)
    if (total) {
      use(total.idx, total.end)
      return { cents: total.cents, currency: total.currency }
    }
    if (!q) return { cents: null, missing: each?.unit ? `Falta la cantidad: el precio es por ${each.unit}` : 'Falta la cantidad' }
    use(p.idx, p.end)
    if (cross) toks[b].used = true
    // "3 x 150 empanadas" are empanadas; in "20 pollos a 350" the 20 is part of what was sold.
    if (!isNoun(after(q))) use(q.idx, q.end)
    // "Peaje 60 x 2": twice 60, not 60 times 2.
    const flip = cross && (q.money || (!p.money && p.cents < q.cents && p.cents <= 10_00 && !isNoun(after(p))))
    const [n, price] = flip ? [p, q] : [q, p]
    const many = [n, ...(more ? [more] : [])].map((h) => h.cents / 100)
    const cents = Math.round(many.reduce((x, y) => x * y, price.cents) / (per ? PER[per] : 1))
    return { cents, currency: price.currency, ...(many.some((x) => x !== 1) ? { by: { many, each: price.cents, ...(per ? { per: words.join(' ') } : {}) } } : {}) }
  }
  return undefined
}

/** What the numbers of a line come to. The ones that are not money stay in the text ("20 pollos"). */
function addUp(toks: Tok[], hits: AmountHit[], months: number | undefined, base: string): Total {
  // "en 12 cuotas de 2300": what each one is, unless the total was said too.
  const part = months ? hits.find((h) => toks[h.idx - 1]?.n === 'de' && toks[h.idx - 2]?.used) : undefined
  if (part && months) {
    toks[part.idx].used = true
    const rest = hits.filter((h) => h !== part)
    if (!rest.length) return { cents: part.cents * months, currency: part.currency, by: { many: [months], each: part.cents } }
    hits = rest
  }
  const each = byEach(toks, hits, base)
  if (each) return each
  const glued = toks.find((k) => !k.used && GLUED.test(k.n))
  if (glued) {
    const [, a, b] = GLUED.exec(glued.n) ?? []
    const many = (parseAmount(a ?? '') ?? 0) / 100
    const cents = parseAmount((b ?? '').replace(/^\D+/, '')) ?? 0
    // "4x4" and "2x1" are names.
    if ((many > 4 || cents > 400) && !hits.some((h) => h.cents >= cents)) {
      glued.used = true
      return { cents: Math.round(many * cents), currency: CURRENCY_WORDS[/^\D+/.exec(b ?? '')?.[0] ?? ''], by: { many: [many], each: cents } }
    }
  }
  if (!hits.length) return { cents: null }
  // "Vendí 20 pollos" says how many, not at how much.
  const only = hits.length === 1 && !hits[0].marked ? hits[0] : undefined
  if (only && isPlural(toks[only.end + 1])) {
    const verb = toks[only.idx - 1]?.n ?? ''
    if (SOLD.has(verb) || (/^compr(e|amos)$/.test(verb) && only.cents < 100 * 100)) return { cents: null, missing: 'Falta el precio' }
  }
  const pick = hits.find((h) => h.marked) ?? hits.reduce((a, b) => (b.cents > a.cents ? b : a))
  toks[pick.idx].used = true
  return { cents: Math.abs(pick.cents), currency: pick.currency }
}

// --- who owes you ---------------------------------------------------------------------

const OWES = new Set(['debe', 'deben', 'adeuda', 'adeudan', 'debiendo'])
/** Between the name and the verb: "Juan todavía me está debiendo". */
const OWES_FILL = new Set(['me', 'nos', 'todavia', 'aun', 'ya', 'ahora', 'solo', 'quedo', 'quedaron', 'esta', 'estan', 'sigue', 'siguen'])
const FIADO = /^(fiad[oa]s?|fiaos?)$/
const LENT = /^prestad[oa]s?$/
/** You took it: on credit or borrowed, it is what you owe. */
const TOOK = new Set(['cogi', 'tome', 'saque', 'busque'])
const NOT_A_NAME = new Set([...OWES, ...OWES_FILL, ...INCOME_VERBS, ...SPENT, 'fie', 'preste', 'prestamo', 'credito', 'no', 'dinero', 'cuartos', 'cada', 'mil', 'quien', 'quienes', 'cuanto', 'di'])
const TITLES = new Set(['don', 'dona', 'sr', 'sr.', 'sra', 'sra.', 'senor', 'senora'])
/** Inside a name: "Pedro de la Cruz", "Luis el mecánico". */
const JOINS = /^(de|del|la|las|los|el)$/
/** Said by who they are to someone: "la mamá de Juan", "mi primo Luis". */
const RELATION = /^(hij[oa]s?|niet[oa]|herman[oa]|prim[oa]|ti[oa]|sobrin[oa]|cunad[oa]|suegr[oa]|novi[oa]|espos[oa]|abuel[oa]|amig[oa]|vecin[oa]|soci[oa]|emplead[oa]|duen[oa]|encargad[oa]|muchach[oa]|compadre|comadre|mama|papa|madre|padre|mujer|marido|yerno|nuera|gente)$/
/** The most common ones here, to know them without a capital: juan ramirez is not Juan Pérez. */
const SURNAMES = new Set(
  'abreu acosta almonte altagracia alvarez angeles aquino arias aza baez batista bautista beltre brito burgos cabrera calderon camacho caraballo carmen castillo castro cedeno collado concepcion contreras cordero corporan cruz cuevas delgado diaz dominguez duran encarnacion espinal espinosa familia feliz fernandez ferreras figueroa flores florentino frias garcia gil gomez gonzalez grullon guerrero guillen guzman heredia hernandez herrera jaquez jerez jesus jimenez leon liriano lopez lora luciano luna marte martinez matos medina mejia mendez mendoza mercedes mieses montero montilla mora morales morel morillo mota moya nunez oleo olivo orbe ortega ortiz ovalles paniagua paredes paula paulino paz pena peralta perdomo perez pichardo pimentel pineda polanco ramirez ramos reyes reynoso rivas rivera rodriguez rojas romero rosa rosado rosario ruiz sanchez santana santos segura serrano severino sosa soto suarez suero tavarez taveras tejada tejeda toribio torres urena valdez valera valerio vargas vasquez vega ventura villar volquez zapata'.split(' '),
)
const capital = (k: Tok | undefined) => !!k && /^\p{Lu}/u.test(k.o)

/** "Debo 500 a Juan", "compré fiado" (not paid yet); "me prestó Luis", "saqué un préstamo" (it has to go back). */
function findOwing(toks: Tok[], given: number): Parsed['owing'] {
  const has = (re: RegExp) => toks.some((k) => re.test(k.n))
  const took = toks.some((k) => TOOK.has(k.n))
  if (given >= 0 ? /^prest/.test(toks[given].n) || has(LENT) : took && (has(LENT) || has(/^prestamo$/))) return 'borrowed'
  if (given >= 0) return undefined
  if (has(/^(debo|debemos)$/) || (has(/^(quede|quedamos)$/) && has(/^debiendo$/)) || toks.some((k, i) => /^(fio|fiaron)$/.test(k.n) && toks[i - 1]?.n === 'me')) return 'unpaid'
  // "Fiado en el colmado": there it is you who took it.
  const trust = toks.findIndex((k) => FIADO.test(k.n))
  return trust >= 0 && !has(/^(pag|abon|sald|cobr|recib)/) && (took || has(/^compr/) || toks[trust + 1]?.n === 'en') ? 'unpaid' : undefined
}

/** "Juan me debe 3000 de 10 pollos", "le presté 2000 a Luis", "fié 10 pollos a Juan": who, and whether it was sold or lent. */
function findOwed(toks: Tok[], people: string[], accounts: Set<string>): OwedSaid | undefined {
  const has = (re: RegExp) => toks.some((k) => !k.used && re.test(k.n))
  // "Se le debe a Juan" is what you owe.
  const owes = toks.findIndex((k, i) => !k.used && OWES.has(k.n) && !/^(le|les|se|lo)$/.test(toks[i - 1]?.n ?? '') && (k.n !== 'debiendo' || OWES_FILL.has(toks[i - 1]?.n ?? '')))
  const pays = has(/^(pag|abon|sald|cobr|recib)/)
  // "Pago préstamo a Juan" is what you owe too.
  const lent = toks.findIndex((k, i) => !k.used && (k.n === 'preste' || (k.n === 'prestamo' && /^al?$/.test(toks[i + 1]?.n ?? '') && !pays) || (LENT.test(k.n) && has(/^(di|dimos)$/))))
  const credit = has(/^vendi/) ? toks.findIndex((k, i) => k.n === 'credito' && toks[i - 1]?.n === 'a') : -1
  if (owes < 0 && lent < 0 && credit < 0 && !has(/^fie$/) && (!has(FIADO) || pays)) return undefined
  // "Juan ya no me debe".
  if (owes >= 0 && toks.slice(0, owes).some((k) => k.n === 'no')) return undefined
  const kind = has(LENT) || lent >= 0 ? 'loan' : 'sale'

  const nameish = (k: Tok | undefined) => !!k && !k.used && /^[a-zñ][a-zñ.'-]*$/.test(k.n) && !STOP.has(k.n) && !NOT_A_NAME.has(k.n) && !FIADO.test(k.n) && !LENT.test(k.n)
  const own: Tok[] = []
  /** "Juan y Pedro me deben". */
  const many = owes >= 0 && toks.slice(Math.max(0, owes - 2), owes + 1).some((k) => /^(deben|adeudan|quedaron|estan|siguen)$/.test(k.n))
  /** The words of a name, from one of them. "Juan alimento 500": a name said with a capital ends at the first word without one. */
  const take = (from: number, step: 1 | -1) => {
    let last: Tok | undefined
    for (let i = from, words = 0; words < 4; i += step, words++) {
      const joins: Tok[] = []
      if (last) for (; joins.length < 3 && toks[i] && !toks[i].used && (JOINS.test(toks[i].n) || (step < 0 && many && toks[i].n === 'y')); i += step) joins.push(toks[i])
      const k = toks[i]
      if (!nameish(k)) break
      if (last && capital(own[0]) && !capital(k) && !(step < 0 ? RELATION.test(k.n) || TITLES.has(k.n) : SURNAMES.has(k.n))) break
      // After it, "de" can also start something else: "a Juan de los pollos", "a Luis del Popular".
      if (last && step > 0 && joins.length) {
        const of = joins.some((j) => /^del?$/.test(j.n))
        if (accounts.has(k.n) || !((of && (RELATION.test(last.n) || SURNAMES.has(k.n))) || (capital(own[0]) && capital(k)))) break
      }
      own.push(...joins, k)
      last = k
    }
    if (step < 0) own.reverse()
  }
  const past = (i: number) => {
    while (toks[i] && (ARTICLES.has(toks[i].n) || /^(un|una|su)$/.test(toks[i].n))) i++
    return i
  }
  if (owes >= 0) {
    let i = owes - 1
    while (toks[i] && OWES_FILL.has(toks[i].n)) toks[i--].used = true
    take(i, -1)
    if (!own.length) take(past(owes + 1), 1)
  }
  for (let i = 0; !own.length && i < toks.length; i++) if (!toks[i].used && /^al?$/.test(toks[i].n) && i + 1 !== credit) take(past(i + 1), 1)
  const names = people.map((p) => ({ p, words: norm(p).split(' ') }))
  if (!own.length) {
    // "Fiado Juan 3500": someone you already know, or a word with a capital.
    const known = names.find(({ words }) => words.every((w) => toks.some((k) => nameish(k) && k.n === w)))
    if (known) own.push(...toks.filter((k) => nameish(k) && known.words.includes(k.n)))
    else {
      const i = toks.findIndex((k, x) => x > 0 && nameish(k) && /^\p{Lu}/u.test(k.o))
      if (i > 0) take(i, 1)
    }
  }
  const said = tidy(own.map((k) => k.o.replace(/[,;.:]+$/, '')).join(' ')).replace(/ (De|Del|La|Las|Los|El|Y)(?= )/g, (w) => w.toLowerCase())
  // Juan's mother is not Juan, and neither are Juan and Pedro.
  const theirs = own.some((k, i) => k.n === 'y' || (RELATION.test(k.n) && /^del?$/.test(own[i + 1]?.n ?? '')))
  const person = people.find((p) => norm(p) === norm(said)) ?? (theirs ? undefined : personIn(said, people)) ?? said
  // The rest of a name you already know: "a Juan de los Palotes".
  if (person !== said) {
    const words = norm(person).split(' ')
    for (let i = toks.indexOf(own[own.length - 1]) + 1; words.includes(toks[i]?.n) && !toks[i].used; i++) own.push(toks[i])
  }
  for (const k of own) k.used = true
  for (const k of toks) if (!k.used && (OWES.has(k.n) || FIADO.test(k.n) || LENT.test(k.n) || /^(fie|di|dimos|quien|quienes)$/.test(k.n))) k.used = true
  if (lent >= 0) toks[lent].used = true
  if (credit >= 0) toks[credit].used = toks[credit - 1].used = true
  return { kind, person, out: lent >= 0 && owes < 0 }
}

/** Which of these people a text names: their first name is enough when nobody else has it. */
function personIn(text: string, people: string[]): string | undefined {
  const toks = tokenize(text)
  const said = new Set(toks.map((k) => k.n))
  let best: string | undefined
  let most = 0
  let tie = false
  for (const p of people) {
    const own = norm(p).split(' ').filter((w) => !TITLES.has(w))
    const at = toks.findIndex((k) => k.n === own[0])
    if (at < 0) continue
    const n = own.filter((w) => said.has(w)).length
    // Juan Ramírez is not Juan Pérez, and neither is Juan de la Cruz.
    let i = at + 1
    while (JOINS.test(toks[i]?.n ?? '')) i++
    if (own.length > 1 && n === 1 && toks[i] && (SURNAMES.has(toks[i].n) || /^\p{Lu}[\p{L}'-]{2,}$/u.test(toks[i].o))) continue
    if (n > most) ((best = p), (most = n), (tie = false))
    else if (n === most) tie = true
  }
  return tie ? undefined : best
}

/** Someone who may be paying you, whose name a text says: they owe you, or they are a client with a fee. */
export const debtorIn = (text: string, data: Pick<AppData, 'receivables' | 'clients'>) => personIn(text, withClients(knownPeople(data.receivables.filter(isOpen)), data.clients))

export const withClients = (people: string[], clients: Client[]) => {
  const had = new Set(people.map(norm))
  return [...people, ...clients.filter((c) => c.active && !had.has(norm(c.name))).map((c) => c.name)]
}

/** The client a text names. */
const clientIn = (text: string, clients: Client[]): Client | undefined => {
  const live = clients.filter((c) => c.active)
  const name = live.length ? personIn(text, [...new Set(live.map((c) => c.name))]) : undefined
  return name ? live.find((c) => c.name === name) : undefined
}

const FEE = /^(mensualidad(es)?|igualas?|anualidad(es)?)$/
/** How many of a client's fees some months are: three of them are one when they pay every quarter. */
const feesIn = (c: Client, months: number) => Math.max(1, Math.round(months / FEE_STEP[c.freq]))
/** "3 meses", "2 mensualidades", "un año": how many of a client's fees, when no other figure is in the line. */
function findFees(toks: Tok[], c: Client): number | undefined {
  const figures = toks.filter((k) => /\d/.test(k.n))
  const i = figures.length ? toks.indexOf(figures[0]) : toks.findIndex((k, j) => /^una?$/.test(k.n) && /^(ano|mes)$/.test(toks[j + 1]?.n ?? ''))
  if (figures.length > 1 || i < 0 || !/^(\d{1,2}|una?)$/.test(toks[i].n)) return undefined
  const count = Number(toks[i].n) || 1
  const unit = toks[i + 1]?.n ?? ''
  let n: number
  if (/^mes(es)?$/.test(unit)) n = feesIn(c, count)
  else if (/^anos?$/.test(unit)) n = feesIn(c, count * 12)
  else if (/^(cuotas?|pagos?)$/.test(unit) || FEE.test(unit)) n = count
  else return undefined
  if (n > MAX_MONTHS) return undefined
  toks[i].used = toks[i + 1].used = true
  return n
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
type Role = 'from' | 'to' | 'with' | 'in' | 'any'
const ROLES: Record<string, Role> = { de: 'from', desde: 'from', del: 'from', a: 'to', al: 'to', hacia: 'to', para: 'to', con: 'with', en: 'in' }

interface Found {
  id: string
  role: Role
  /** The words it took, to give them back when they turn out to say something else. */
  own: Tok[]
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
  // An account can be called like a business. In "vendí 20 pollos" the word is what was sold; in "de la caja de pollos", the account.
  const goods = new Set(data.businesses.flatMap((b) => nameStems(b.name)))
  const isGoods = (j: number) => {
    if (!goods.has(stem(toks[j].n))) return false
    let i = j - 1
    while (i >= 0 && (ARTICLES.has(toks[i].n) || /^(de|del)$/.test(toks[i].n))) i--
    return !/^(cuenta|caja|con|desde|efectivo)$/.test(toks[i]?.n ?? '')
  }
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
        if (words.includes(n) && !isGoods(j)) names++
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
    const took: Tok[] = []
    const take = (k: Tok) => {
      if (k.used) return
      k.used = true
      took.push(k)
    }
    for (let j = i; j < best.end; j++) take(toks[j])
    // What comes before it says which way the money goes: "a la cuenta de ahorro", "con mi visa".
    let j = i - 1
    for (; j >= 0; j--) {
      const n = toks[j].n
      if (ARTICLES.has(n) || n === 'cuenta' || n === 'banco') take(toks[j])
      else if ((n === 'de' || n === 'en') && (toks[j - 1]?.n === 'cuenta' || toks[j - 1]?.n === 'banco')) take(toks[j])
      else break
    }
    // "a crédito" is how it was bought, not where the money went.
    const role = j >= 0 && toks[j].n === 'a' && toks[i].n === 'credito' ? 'with' : (j >= 0 && ROLES[toks[j].n]) || 'any'
    if (role !== 'any') take(toks[j])
    out.push({ id: best.a.id, role, own: took })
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
  // "200 pollitos" are for Pollos too.
  const said = new Set(words.map((w) => stem(norm(w))).flatMap((w) => [w, w.replace(/it([oa])$/, '$1')]).filter((w) => w.length >= 3))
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

/** The categories you gave each shop, by kind, the latest first. Worked out once for each list of movements, not on every key. */
const chosen = new WeakMap<Tx[], Map<string, Tx[]>>()
function choices(txs: Tx[]): Map<string, Tx[]> {
  const known = chosen.get(txs)
  if (known) return known
  const m = new Map<string, Tx[]>()
  for (const t of txs) {
    const key = t.categoryId ? merchantKey(t.payee) : ''
    if (!key) continue
    const own = m.get(`${t.type}|${key}`)
    if (!own) m.set(`${t.type}|${key}`, [t])
    else if (!own.some((x) => x.categoryId === t.categoryId)) own.push(t)
  }
  chosen.set(txs, m)
  return m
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
  const hist = key ? choices(data.txs).get(`${type}|${key}`)?.find((t) => exists(t.categoryId)) : undefined
  const biz = businessCategory(data, type, words)
  // What you chose before wins, unless the business it names came later: then the business takes over.
  const histIsBiz = !!hist && data.categories.some((c) => c.id === hist.categoryId && !!c.businessId && data.businesses.some((b) => b.id === c.businessId))
  if (hist?.categoryId && (!biz || histIsBiz || hist.createdAt >= biz.since)) return { id: hist.categoryId, source: 'history' }
  if (biz) return { id: biz.id, source: 'business' }
  const m = matchMerchant(np)
  if (m && exists(m[1])) return { id: m[1], source: 'merchant' }
  const joined = ` ${words.join(' ')} `
  for (const [kw, cat] of KEYWORDS) if (joined.includes(` ${kw} `) && exists(cat)) return { id: cat, source: 'keyword' }
  // "2 cafés": the same word in the plural.
  const stems = new Set(words.map(stem))
  for (const [kw, cat] of KEYWORDS) if (stems.has(stem(kw)) && exists(cat)) return { id: cat, source: 'keyword' }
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

export function parseOne(raw: string, data: AppData, today: ISODate, inherit?: Partial<Parsed>, prev?: Parsed): Parsed {
  const toks = tokenize(raw)
  const s = data.settings
  const tags: string[] = []
  for (const k of toks)
    if (k.o.startsWith('#') && k.o.length > 1) {
      tags.push(k.o.slice(1))
      k.used = true
    }

  dropTime(toks)
  let months = findMonths(toks)
  const debtLine = !!prev?.owed || toks.some((k, i) => OWES.has(k.n) || FIADO.test(k.n) || LENT.test(k.n) || /^(fie|preste|prestamo)$/.test(k.n) || (k.n === 'credito' && toks[i - 1]?.n === 'a'))
  const due = debtLine ? findDue(toks, today) : undefined
  const date = findDate(toks, today)
  const useAll = (hit: (n: string) => boolean) => {
    for (const k of toks) if (hit(k.n)) k.used = true
  }
  const wordy = (k: Tok | undefined) => !!k && !k.used && !!k.n && !STOP.has(k.n) && !/\d/.test(k.n)

  // --- which way the money goes ---
  // Not "se me cayó": that is something that broke.
  const me = (i: number) => /^(me|nos)$/.test(toks[i]?.n ?? '') && toks[i - 1]?.n !== 'se'
  /** "Me pagó", "me lo mandó", "me hicieron un depósito": the word that says it. */
  const given = toks.findIndex((k, i) => {
    if (k.used || !(me(i - 1) || (me(i - 2) && /^l[aeo]s?$/.test(toks[i - 1].n)))) return false
    return GIVEN.has(k.n) || (ARRIVED.has(k.n) && toks.slice(i + 1, i + 4).some((x) => MONEY_NOUNS.has(x.n)))
  })
  const spent = given < 0 && toks.some((k) => SPENT.has(k.n))
  const owing = findOwing(toks, given)
  let owed = given < 0 && !spent && !owing ? findOwed(toks, withClients(knownPeople(data.receivables), data.clients), new Set([...Object.keys(KIND_WORDS), ...GENERIC_ACCOUNT_WORDS, ...data.accounts.flatMap(accountWords)])) : undefined
  let payWord = given < 0 && !owed ? toks.find((k) => !k.used && PAY_WORDS.has(k.n)) : undefined
  /** Who pays you, when they already owed you. In "pago a Juan" it is you who pays. */
  let from: string | undefined
  const debtor = () => debtorIn(raw, data)
  if (payWord && !spent && !owing && /^(pago|abono|saldo)$/.test(payWord.n)) {
    from = debtor()
    let i = from ? toks.findIndex((k) => k.n === norm(from ?? '').split(' ').find((w) => !TITLES.has(w))) - 1 : -1
    while (i >= 0 && (ARTICLES.has(toks[i].n) || TITLES.has(toks[i].n))) i--
    if (from && /^al?$/.test(toks[i]?.n ?? '')) from = undefined
    if (from) {
      payWord.used = true
      payWord = undefined
    }
  }
  // In "pago a María" the money is yours.
  const client = owed || owing || spent || payWord ? undefined : clientIn(raw, data.clients)
  const pays = !!payWord || !!inherit?.pays
  const bought = toks.some((k) => BUY_WORDS.has(k.n))
  const cashOut = toks.find((k) => !k.used && CASH_OUT.has(k.n))
  const cashIn = given < 0 ? toks.find((k) => !k.used && CASH_IN.has(k.n)) : undefined
  // "Cobro mensualidad" is yours; "cobro del banco", "me cobró 150" and "Juan cobró 500" are not.
  const charge = toks.findIndex((k) => !k.used && /^(cobros?|cobraron)$/.test(k.n))
  const collects = charge >= 0 && /^cobros?$/i.test(toks[charge].o) && !me(charge - 1) && !toks.slice(0, charge).some(wordy) && !toks.some((k) => BANK_WORDS.has(k.n))
  /** "Juan depositó 3000": someone else did it, by its accent, so it comes to you unless it names something you spend on. */
  const did = given < 0 && !spent && !from ? toks.findIndex((k) => GIVEN.has(k.n) && /ó[.,;:!?]*$/i.test(k.o)) : -1
  const gets = given >= 0 || !!from || collects || (!spent && toks.some((k) => !k.used && INCOME_VERBS.has(k.n)))
  const moves = toks.some((k) => !k.used && MOVE_VERBS.has(k.n))
  const moveNoun = toks.findIndex((k) => !k.used && MOVE_NOUNS.has(k.n))
  const plus = !!toks[0]?.o.startsWith('+')
  let told = !!owed || !!owing || moves || moveNoun >= 0 || gets || spent || !!payWord || plus
  let type: Parsed['type'] = 'expense'
  if (owed) type = owed.kind === 'sale' ? 'income' : 'expense'
  else if (owing) type = owing === 'borrowed' ? 'income' : 'expense'
  else if (moves || (moveNoun >= 0 && !gets)) type = 'transfer'
  else if (gets || plus) type = 'income'
  else if (!spent && !bought && toks.some((k) => !k.used && INCOME_NOUNS.has(k.n))) ((type = 'income'), (told = true))
  let got = gets && !toks.some((k) => /^vendi/.test(k.n))

  if (given >= 0) toks[given].used = true
  if (charge >= 0) toks[charge].used = true
  if (given >= 0 || from) useAll((n) => MONEY_NOUNS.has(n))
  if (got || owing) useAll((n) => FIADO.test(n))
  if (owing) useAll((n) => LENT.test(n) || TOOK.has(n) || /^(debo|debemos|quede|quedamos|debiendo|fio|fiaron|prestamo)$/.test(n))
  toks.forEach((k, i) => {
    // "Le di 500 a mi hijo", but not "Di Napoli 900".
    const di = /^(di|dimos)$/.test(k.n) && (/^les?$/.test(toks[i - 1]?.n ?? '') || /^(a|al|\D{0,3}\d.*)$/.test(toks[i + 1]?.n ?? ''))
    if (di || FILL_VERBS.has(k.n) || INCOME_VERBS.has(k.n) || MOVE_VERBS.has(k.n) || MOVE_NOUNS.has(k.n) || EXPENSE_WORDS.has(k.n)) k.used = true
  })

  const base = s?.baseCurrency ?? 'DOP'
  let accs = findAccounts(toks, data, today, pays && type !== 'income', !!months)
  /** "María me pagó 3 meses": how many of their fees, instead of how much. */
  const fees = client ? findFees(toks, client) : undefined
  const sum = addUp(toks, findAmounts(toks), months, base)
  let amount = sum.cents
  let said = sum.currency
  let saidCents = sum.cents
  if (toks.some((k) => k.used && /^-\D{0,3}\d/.test(k.n))) type = 'expense'

  const acc = (id: string | undefined) => data.accounts.find((a) => a.id === id)
  const owes = (f: Found) => isDebtType(acc(f.id)?.type ?? 'cash')
  const isLoan = (f: Found) => acc(f.id)?.type === 'loan'
  /** Whether the line says something else besides these words: a shop, a thing. */
  const alone = (fill?: Set<string>) => toks.every((k) => k.used || !k.n || STOP.has(k.n) || k === payWord || k === cashOut || k === cashIn || fill?.has(k.n))
  const useUp = (fill: Set<string>) => {
    for (const k of toks) if (k === payWord || k === cashOut || k === cashIn || fill.has(k.n)) k.used = true
  }
  // "Gasolina del carro": a loan is paid, never paid with. Its words are part of what was bought.
  const paysOff = type !== 'income' && !bought && !owed && !owing && alone(PAY_FILL)
  accs = accs.filter((f) => {
    if (!isLoan(f) || paysOff) return true
    for (const k of f.own) k.used = false
    return false
  })
  if (type === 'transfer' && accs.length < 2 && !accs.some((f) => f.role === 'to') && !cashIn && !cashOut && toks.some(wordy)) {
    // "transferí 2000 a mi mamá": no account of yours gets it. "Transferencia de Juan" comes from him.
    type = moveNoun >= 0 && toks[moveNoun + 1]?.n === 'de' && toks.slice(moveNoun + 2).some(wordy) ? 'income' : 'expense'
    if (type === 'income') got = true
  }
  /** Where the money for a transfer usually comes from, leaving one account out. */
  const source = (not?: string) => defaultAccount({ ...data, accounts: data.accounts.filter((a) => a.id !== not) }, today, 'transfer')

  let accountId: string | undefined
  let toAccountId: string | undefined
  let name = ''
  const cash = data.accounts.find((a) => a.type === 'cash' && !a.archived)
  const debt = type === 'income' || bought || owed ? undefined : accs.find((f) => owes(f) && f.role !== 'with' && (pays || f.role === 'to' || isLoan(f)))
  const notCash = accs.find((f) => f.id !== cash?.id)
  const saves = toks.some((k) => SAVED.has(k.n))
  if (owed) {
    // Money lent leaves one of your accounts; what was sold on credit touches none until they pay.
    accountId = owed.out ? accs.find((f) => !owes(f))?.id : undefined
  } else if (debt && alone(PAY_FILL)) {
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
    const src = accs.find((a) => a.role === 'from' || a.role === 'with') ?? accs.find((a) => !pays || !owes(a))
    const to = accs.find((a) => a.role === 'to' && a.id !== src?.id) ?? accs.find((a) => a.id !== src?.id)
    accountId = src?.id
    toAccountId = to?.id
    if (toAccountId) type = 'transfer'
  } else if (accs.length === 1) {
    // "5000 al ahorro", and nothing else: it goes from one account to another.
    const to = accs[0].role === 'to' || (saves && accs[0].role !== 'from')
    if (to && (type === 'transfer' || (type === 'expense' && !bought && alone()))) {
      type = 'transfer'
      toAccountId = accs[0].id
    } else accountId = accs[0].id
  }
  const live = data.accounts.filter((a) => !a.archived)
  // "Ahorré 2000" does not say where: to your savings.
  if (type === 'transfer' && saves && !toAccountId) toAccountId = live.find((a) => a.type === 'savings' && a.id !== accountId)?.id
  if (cashIn && type === 'expense' && !owing) {
    // "Deposité 5000 de los cocos", "depósito de Juan": it came in. "Deposité 5000 a Juan" went out, and "depósito del alquiler" too.
    const i = toks.findIndex((k) => k !== cashIn && wordy(k))
    let j = i - 1
    while (j >= 0 && ARTICLES.has(toks[j].n)) j--
    const prep = toks[j]?.n ?? ''
    const mine = /^(deposite|ingrese)$/.test(cashIn.n)
    if (i >= 0 && !/^(al?|para)$/.test(prep) && toks[j - 1]?.n !== 'cuenta' && (mine || i < toks.indexOf(cashIn) || (prep === 'de' && j === i - 1))) ((type = 'income'), (told = true))
    cashIn.used = true
  }

  let rest = toks.filter((k) => !k.used)
  if (did >= 0 && type === 'expense') rest = rest.filter((k) => k !== toks[did])
  const words = rest.map((k) => k.n).filter((n) => n && !STOP.has(n))
  const restText = rest
    .filter((k) => !STOP.has(k.n))
    .map((k) => k.o.replace(/^[+]/, '').replace(/[,;]+$/, ''))
    .join(' ')
  const merchant = matchMerchant(norm(restText))
  let payee = name || (merchant ? merchant[0] : tidy(restText))
  if (owing === 'borrowed') payee = payee ? `Préstamo de ${payee}` : 'Préstamo'
  if (sum.by?.of) payee ||= `Cambio de ${CURRENCY_NAMES[sum.by.of] ?? sum.by.of}`

  // --- what the line does not say, from what came before it ---
  const guess = (t: 'expense' | 'income') => guessCategory(data, payee || words.join(' '), t, words)
  const onDebt = accs.some(owes)
  const fee = words.some((w) => FEE.test(w))
  /** The amount is a client's fee, or several of them, in this currency. */
  const isFee = (c: Client, cur: string) => !!s && !!amount && covers(s, feeQueue(c, data.receivables, s, today), amount, cur) > 0
  /** A client and their fee, or the very amount of it: they paid you. */
  const paysFee = () => !!client && (fee || !!fees || isFee(client, said ?? base) || (!said && !!client.currency && isFee(client, client.currency)))
  if (type === 'expense' && did >= 0 && !onDebt && (!guess('expense').id || (client && fee))) ((type = 'income'), (told = got = true))
  else if (type === 'expense' && !told && !onDebt && !(prev?.told && prev.type === 'expense') && paysFee() && !guess('expense').id) ((type = 'income'), (told = got = true))
  else if (!told && type === 'expense' && !months && !onDebt && !(prev?.told && prev.type === 'expense')) {
    const out = guess('expense')
    const into = guess('income')
    const learned = (g: typeof out) => g.source === 'history' || g.source === 'rule'
    if (prev?.owed && !out.id && words.length <= 3) {
      // "Juan me debe 3000 y Luis 2000"
      owed = { ...prev.owed, person: payee }
      type = prev.type
      payee = ''
      words.length = 0
    } else if (prev?.told && prev.type === 'income') {
      // "cobré 5000 de Juan y 3000 de Pedro"; "vendí pollos 7000, gasolina 500" is not one more sale.
      if (!out.id || into.source === 'business') ((type = 'income'), (got = !!prev.got))
    } else if (learned(into)) {
      if (!learned(out)) type = 'income'
    } else if (into.source === 'business') {
      // "20 pollos a 350": Pollos is what you sell and what you spend on, but this is a sale. Chicks ("200 pollitos a 55") are bought.
      if (!out.id || (out.source === 'business' && (fee || (sum.by && !words.some((w) => /it[oa]s?$/.test(w)))))) type = 'income'
    } else if (fee && !out.id && data.businesses.length && rest.some((k, i) => i > 0 && /^\p{Lu}/u.test(k.o))) type = 'income' // "mensualidad Pedro 2500"
    told = !!prev?.told && type === prev.type
  }
  // "Juan me pagó 5000 y me debe 3000"
  if (owed && !owed.person && prev) owed.person = prev.owed?.person || prev.from || (prev.got ? prev.payee : '')
  if (type === 'income' && !owed && !owing && !from && got) from = debtor()
  // "Juan me pagó todo"
  if (from && !amount && (toks[given]?.n === 'saldo' || toks.some((k) => /^(todo|completo|deuda|resto|saldo)$/.test(k.n)))) amount = data.receivables.reduce((n, r) => (norm(r.person) === norm(from ?? '') ? n + leftOf(r) : n), 0)
  if (from && payee) payee = tidy(payee.replace(/(^|\s)(todo|completo|deuda|resto|saldo)(?=\s|$)/gi, ' '))
  const payer = from && client && norm(client.name) === norm(from) ? client : undefined
  /** "Mensualidad de enero de María" says nothing more than who. */
  let onlyFee = false
  if (payer && s) {
    const own = new Set(norm(payer.name).split(' '))
    const months = words.filter((w) => w in MONTHS).length
    const cur = payer.currency ?? base
    if (!amount && !sum.missing) {
      // "María me pagó": the fee is known. The oldest one owed, or the next; more when the line says how many.
      amount = feeQueue(payer, data.receivables, s, today)
        .slice(0, fees ?? feesIn(payer, months))
        .reduce((n, r) => n + leftIn(r, cur, s), 0)
      if (amount) ((said = cur), (saidCents = amount))
    } else if (!said && cur !== base && !isFee(payer, base) && isFee(payer, cur)) said = cur // "María me pagó 25", and the fee is US$25
    onlyFee = words.every((w) => own.has(w) || FEE.test(w) || w in MONTHS || /^(mes|meses|pago|todo|completo|deuda|resto|saldo)$/.test(w))
    if (onlyFee) payee = payer.name
  }

  let categoryId: string | undefined
  let categorySource: Parsed['categorySource']
  if (type !== 'transfer' && owed?.kind !== 'loan') {
    const g = guess(type)
    categoryId = g.id
    categorySource = g.source
    if (g.rename) payee = g.rename
    if (payer?.categoryId && (onlyFee || !categoryId) && data.categories.some((c) => c.id === payer.categoryId && !c.archived)) ((categoryId = payer.categoryId), (categorySource = 'history'))
    if (!categoryId && type === 'income' && data.categories.some((c) => c.id === 'otros_ingresos')) {
      categoryId = words.some((w) => SALARY_WORDS.has(w)) && data.categories.some((c) => c.id === 'salario') ? 'salario' : 'otros_ingresos'
      categorySource = 'type'
    }
    // "La compra 4500", "compra del mes": the groceries.
    if (type === 'expense' && toks.some((k) => /^compras?$/.test(k.n)) && words.every((w) => /^(compras|mes|semana|quincena|dia|casa)$/.test(w))) {
      payee = tidy(['Compra', ...words.filter((w) => w !== 'compras')].join(' '))
      if (!categoryId && data.categories.some((c) => c.id === 'super' && !c.archived)) ((categoryId = 'super'), (categorySource = 'keyword'))
    }
  }
  if (!payee && !owed) {
    if (type === 'transfer') payee = 'Transferencia'
    else if (categoryId) payee = data.categories.find((c) => c.id === categoryId)?.name ?? ''
  }

  // --- the account, when it was not named, and the currency ---
  /** The same card in the currency that was said, when it has one. */
  const sideIn = (id: string, cur: string) => {
    const a = acc(id)
    const main = a?.cardOf ?? id
    return a?.currency === cur ? id : (live.find((x) => x.currency === cur && (x.id === main || x.cardOf === main))?.id ?? id)
  }
  const needs = !accountId && (!owed || owed.out)
  if (needs && inherit?.type === type && !inherit.settles) accountId = inherit.accountId
  if (needs && !accountId && type === 'expense' && months) {
    const cards = live.filter((a) => a.type === 'credit' && !a.cardOf)
    if (cards.length) accountId = likelyCard(data, cards, today, false).id
  }
  /** Money that comes in, or that you lend or send, does not go through a card. Neither does what you took on credit without naming one. */
  const offCards = !!owed || moves || owing === 'unpaid'
  const usable = type === 'income' || offCards ? live.filter((a) => !isDebtType(a.type)) : live
  if (needs && !accountId && type !== 'transfer' && said) {
    const same = usable.filter((a) => a.currency === said)
    const used = data.txs.find((t) => t.type === type && same.some((a) => a.id === t.accountId))
    if (same.length) accountId = used?.accountId ?? (type === 'expense' && said !== base ? same.find((a) => a.type === 'credit')?.id : undefined) ?? defaultAccount({ ...data, accounts: same }, today, type)
  }
  if (needs) accountId ??= type === 'transfer' ? source(toAccountId) : defaultAccount(offCards ? { ...data, accounts: usable } : data, today, type)
  if (said && accountId) accountId = sideIn(accountId, said)
  if (said && toAccountId) toAccountId = sideIn(toAccountId, said)
  if (type === 'transfer' && accountId === toAccountId) toAccountId = undefined

  let toAmount: number | undefined
  let how: string | undefined
  let noRate: string | undefined
  // A debt is counted in your main currency.
  const cur = owed ? s?.baseCurrency : acc(accountId)?.currency
  if (s && cur && sum.by) {
    const { many, each, per, of } = sum.by
    const price = fmtMoney(each, said ?? cur, s.locale)
    how = of
      ? `${fmtMoney(many[0] * 100, of, s.locale)} a ${price}`
      : per
        ? `${fmtNumber(many[0], s.locale, 2)} a ${price} ${per}`
        : [...many.map((n) => fmtNumber(n, s.locale, 2)), price].join(' × ')
  }
  if (s && said && cur && amount && said !== cur) {
    // "42 dólares" on an account in pesos is not 42 pesos.
    if (type === 'transfer' && acc(toAccountId)?.currency === said) toAmount = amount
    else how ??= fmtMoney(amount, said, s.locale)
    amount = exchange(amount, said, cur, s)
    if (amount === null) noRate = said
  }
  let note: string | undefined
  if (months && (type !== 'expense' || acc(accountId)?.type !== 'credit')) {
    if (type === 'expense') note = `En ${months} cuotas`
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
  if (how) out.how = how
  if (sum.missing && !amount) out.missing = sum.missing
  if (said && saidCents) out.said = { cents: saidCents, currency: said }
  if (noRate) out.noRate = noRate
  if (pays) out.pays = true
  if (debt && type === 'expense') out.settles = true
  if (told) out.told = true
  if (got && type === 'income' && !owed) out.got = true
  if (owed) {
    const { kind, person, out: lent } = owed
    out.owed = { kind, person, out: lent, ...(due ? { due } : {}), ...(prev?.from && norm(prev.from) === norm(person) ? { again: true } : {}) }
  }
  if (from && type === 'income' && !owed) out.from = from
  if (owing) out.owing = owing
  return out
}

/** The movement a line becomes. Null while something is missing. */
export function draftTx(p: Pick<Parsed, 'amount' | 'type' | 'date' | 'payee' | 'categoryId' | 'accountId' | 'toAccountId' | 'toAmount' | 'months' | 'how' | 'note' | 'tags' | 'owed'>, rest: Pick<Tx, 'id' | 'source' | 'createdAt'>): Tx | null {
  if (p.owed || !p.amount || p.amount <= 0 || !p.accountId || (p.type === 'transfer' && (!p.toAccountId || p.toAccountId === p.accountId))) return null
  const t: Tx = { ...rest, date: p.date, amount: p.amount, type: p.type, accountId: p.accountId, payee: p.payee.trim() || (p.type === 'transfer' ? 'Transferencia' : 'Movimiento') }
  if (p.type === 'transfer') {
    t.toAccountId = p.toAccountId
    if (p.toAmount) t.toAmount = p.toAmount
  } else {
    if (p.categoryId) t.categoryId = p.categoryId
    if (p.type === 'expense' && p.months) t.months = p.months
  }
  const note = [p.how, p.note].filter(Boolean).join(' · ')
  if (note) t.note = note
  if (p.tags.length) t.tags = p.tags
  return t
}

/** "200 súper y 50 gasolina ayer" → two drafts sharing the date. */
export function parseMany(raw: string, data: AppData, today: ISODate): Parsed[] {
  const text = figures(raw.trim())
  if (!text) return []
  const whole = parseOne(text, data, today)
  const digit = (i: number) => /\d/.test(text[i] ?? '')
  const parts = text
    // A comma between digits is a thousands separator (2,350), not a new item.
    .replace(/,/g, (c, i: number) => (digit(i - 1) && digit(i + 1) ? c : ';'))
    .split(/\s+y\s+|\s*[;\n]\s*|\s+e\s+(?=\d)/i)
    .filter((p) => p.trim())
  const withNumbers = parts.filter((p) => /\d/.test(p))
  if (parts.length >= 2 && withNumbers.length === parts.length) {
    // "café 150, pan 50, total 200": the total is not one more.
    const last = /^(en )?total\b|^son\b/i.test(parts[parts.length - 1].trim()) ? parts.pop() : undefined
    if (parts.length === 1) return [whole]
    let prev: Parsed | undefined
    const items = parts.map((p) => (prev = parseOne(p, data, today, whole, prev)))
    const sum = last ? parseOne(last, data, today).amount : null
    if (items.every((i) => i.amount) && (!last || items.reduce((n, i) => n + (i.amount ?? 0), 0) === sum)) return items
  }
  return [whole]
}
