// Money is stored as integer hundredths ("cents") of the account's currency.

export interface CurrencyMeta {
  code: string
  name: string
}

export const CURRENCIES: CurrencyMeta[] = [
  { code: 'DOP', name: 'Peso dominicano' },
  { code: 'USD', name: 'Dólar estadounidense' },
  { code: 'EUR', name: 'Euro' },
  { code: 'MXN', name: 'Peso mexicano' },
  { code: 'COP', name: 'Peso colombiano' },
  { code: 'ARS', name: 'Peso argentino' },
  { code: 'CLP', name: 'Peso chileno' },
  { code: 'PEN', name: 'Sol peruano' },
  { code: 'UYU', name: 'Peso uruguayo' },
  { code: 'BOB', name: 'Boliviano' },
  { code: 'PYG', name: 'Guaraní' },
  { code: 'GTQ', name: 'Quetzal' },
  { code: 'CRC', name: 'Colón costarricense' },
  { code: 'HNL', name: 'Lempira' },
  { code: 'NIO', name: 'Córdoba' },
  { code: 'PAB', name: 'Balboa' },
  { code: 'VES', name: 'Bolívar' },
  { code: 'BRL', name: 'Real brasileño' },
  { code: 'CAD', name: 'Dólar canadiense' },
  { code: 'GBP', name: 'Libra esterlina' },
  { code: 'CHF', name: 'Franco suizo' },
  { code: 'JPY', name: 'Yen' },
]

const fmtCache = new Map<string, Intl.NumberFormat>()
function nf(locale: string, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = locale + JSON.stringify(opts)
  let f = fmtCache.get(key)
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, opts)
    } catch {
      f = new Intl.NumberFormat('es-DO', { ...opts, currency: opts.currency ? 'USD' : undefined })
    }
    fmtCache.set(key, f)
  }
  return f
}

export function currencyDecimals(code: string): number {
  return nf('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2
}

/** "RD$", "US$", "€": how a currency is written in this locale. */
export const currencySymbol = (code: string, locale: string) => nf(locale, { style: 'currency', currency: code }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? code

const WORD: Record<string, string> = { DOP: 'pesos', MXN: 'pesos', COP: 'pesos', ARS: 'pesos', CLP: 'pesos', UYU: 'pesos', USD: 'dólares', CAD: 'dólares', EUR: 'euros', GBP: 'libras', BRL: 'reales', PEN: 'soles' }
/** The currency inside a sentence: "pesos", "dólares". */
export const currencyWord = (code: string) => WORD[code] ?? code

/** A rate as typed ("61,5"), or null. */
export function parseRate(raw: string): number | null {
  const n = Number(raw.replace(/\s/g, '').replace(',', '.'))
  return raw.trim() && Number.isFinite(n) && n > 0 ? n : null
}

export const MINUS = '−'

export interface FmtOpts {
  /** 'auto' hides ,00 on whole amounts. */
  decimals?: 'auto' | 'always' | 'never'
  sign?: boolean
  compact?: boolean
  /** Without the currency, where a heading already says it. */
  bare?: boolean
}

export function fmtMoney(cents: number, currency: string, locale: string, o: FmtOpts = {}): string {
  const value = cents / 100
  const dec = currencyDecimals(currency)
  const mode = o.decimals ?? 'auto'
  const whole = Math.round(value) === value
  const showDec = dec > 0 && (mode === 'always' || (mode === 'auto' && !whole))
  const opts: Intl.NumberFormatOptions = o.compact
    ? { ...(o.bare ? {} : { style: 'currency', currency }), notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }
    : {
        ...(o.bare ? {} : { style: 'currency', currency }),
        minimumFractionDigits: showDec ? dec : 0,
        maximumFractionDigits: showDec ? dec : 0,
      }
  let out = nf(locale, opts).format(Math.abs(value))
  // In Spanish some browsers write «9.8 K» but «12 k»: one way, always.
  if (o.compact && locale.startsWith('es')) out = out.replace(/(\d\s?)K$/, '$1k')
  if (value < 0 && Math.abs(value) >= 0.005) out = MINUS + out
  else if (o.sign && value > 0) out = '+' + out
  return out
}

/** Parts for big figures: symbol/sign, integer, decimal separator + decimals. */
export function moneyParts(cents: number, currency: string, locale: string) {
  const dec = currencyDecimals(currency)
  const value = cents / 100
  const parts = nf(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).formatToParts(Math.abs(value))
  let head = ''
  let frac = ''
  let tail = ''
  let seenInt = false
  for (const p of parts) {
    if (p.type === 'decimal' || p.type === 'fraction') frac += p.value
    else if (p.type === 'integer' || p.type === 'group') {
      head += p.value
      seenInt = true
    } else if (!seenInt) head += p.value
    else tail += p.value
  }
  return { sign: value < 0 ? MINUS : '', main: head, frac, tail }
}

export function fmtNumber(n: number, locale: string, maxFrac = 0): string {
  return nf(locale, { maximumFractionDigits: maxFrac }).format(n)
}

export function fmtPct(ratio: number, locale: string, maxFrac = 0): string {
  return nf(locale, { style: 'percent', maximumFractionDigits: maxFrac }).format(ratio)
}

export const toCents = (n: number) => Math.round(n * 100)

/** Parse what a person types in an amount field: 1,234.56 · 1.234,56 · 1234,5 · $90 */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/[^\d.,-]/g, '')
  if (!s || !/\d/.test(s)) return null
  const neg = s.startsWith('-')
  s = s.replace(/-/g, '')
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  let normalized: string
  if (lastDot >= 0 && lastComma >= 0) {
    const decSep = lastDot > lastComma ? '.' : ','
    const groupSep = decSep === '.' ? ',' : '.'
    normalized = s.split(groupSep).join('').replace(decSep, '.')
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ','
    const pieces = s.split(sep)
    const after = pieces[pieces.length - 1]
    if (pieces.length > 2 || after.length === 3) normalized = pieces.join('')
    else normalized = pieces.slice(0, -1).join('') + '.' + after
  } else normalized = s
  const n = Number(normalized)
  if (!Number.isFinite(n)) return null
  return toCents(neg ? -n : n)
}

/** Value of `cents` (in `from`) expressed in the base currency, using rates[code] = base per 1 unit. */
export function convert(cents: number, from: string, base: string, rates: Record<string, number>): number {
  if (from === base) return cents
  const r = rates[from]
  if (!r || !Number.isFinite(r)) return cents
  return Math.round(cents * r)
}

/** Cents of one currency in another, by way of your main one. Null when there is no rate for it. */
export function exchange(cents: number, from: string, to: string, s: { baseCurrency: string; rates: Record<string, number> }): number | null {
  if (from === to) return cents
  const known = (c: string) => c === s.baseCurrency || (s.rates[c] > 0 && Number.isFinite(s.rates[c]))
  if (!known(from) || !known(to)) return null
  const inBase = convert(cents, from, s.baseCurrency, s.rates)
  return to === s.baseCurrency ? inBase : Math.round(inBase / s.rates[to])
}
