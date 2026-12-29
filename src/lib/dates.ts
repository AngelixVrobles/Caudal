// Dates are local calendar days as 'YYYY-MM-DD'. Never toISOString (that is UTC).

export type ISODate = string

const pad = (n: number) => String(n).padStart(2, '0')

export function toISO(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function todayISO(): ISODate {
  return toISO(new Date())
}

export function parseISO(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12)
}

export function isISODate(s: unknown): s is ISODate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = parseISO(s)
  return toISO(d) === s
}

export function addDays(s: ISODate, n: number): ISODate {
  const d = parseISO(s)
  d.setDate(d.getDate() + n)
  return toISO(d)
}

export function daysInMonth(y: number, m0: number): number {
  return new Date(y, m0 + 1, 0).getDate()
}

/** Add months keeping the day where possible (31 Jan + 1 → 28/29 Feb). */
export function addMonths(s: ISODate, n: number, anchorDay?: number): ISODate {
  const d = parseISO(s)
  const day = anchorDay ?? d.getDate()
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1, 12)
  target.setDate(Math.min(day, daysInMonth(target.getFullYear(), target.getMonth())))
  return toISO(target)
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((parseISO(a).getTime() - parseISO(b).getTime()) / 86_400_000)
}

export const monthKey = (s: ISODate) => s.slice(0, 7)

export interface Period {
  key: string // YYYY-MM of the period's first day
  start: ISODate
  end: ISODate
}

/** The budget period containing `s`, for periods that start on `startDay` (1–28). */
export function periodFor(s: ISODate, startDay = 1): Period {
  const d = parseISO(s)
  let y = d.getFullYear()
  let m = d.getMonth()
  if (d.getDate() < startDay) {
    m -= 1
    if (m < 0) {
      m = 11
      y -= 1
    }
  }
  const start = toISO(new Date(y, m, startDay, 12))
  const end = addDays(addMonths(start, 1, startDay), -1)
  return { key: `${y}-${pad(m + 1)}`, start, end }
}

export function shiftPeriod(p: Period, n: number, startDay = 1): Period {
  return periodFor(addMonths(p.start, n, startDay), startDay)
}

export function inRange(s: ISODate, start: ISODate, end: ISODate): boolean {
  return s >= start && s <= end
}

const dtfCache = new Map<string, Intl.DateTimeFormat>()
function dtf(locale: string, o: Intl.DateTimeFormatOptions) {
  const k = locale + JSON.stringify(o)
  let f = dtfCache.get(k)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, o)
    dtfCache.set(k, f)
  }
  return f
}

const clean = (s: string) => s.replace(/\./g, '').replace(/\s+de\s+/g, ' ')

/** "18 ene". The year only when it takes one to know which: another year, and more than half a year away. */
export function fmtDay(s: ISODate, locale: string, withYear?: boolean): string {
  const d = parseISO(s)
  const now = new Date()
  const y = withYear ?? (d.getFullYear() !== now.getFullYear() && Math.abs(d.getTime() - now.getTime()) > 183 * 86_400_000)
  return clean(dtf(locale, { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) }).format(d))
}

export function fmtRelDay(s: ISODate, locale: string, today = todayISO()): string {
  const diff = diffDays(s, today)
  if (diff === 0) return 'Hoy'
  if (diff === -1) return 'Ayer'
  if (diff === 1) return 'Mañana'
  if (diff > 1 && diff < 7) return capitalize(dtf(locale, { weekday: 'long' }).format(parseISO(s)))
  return fmtDay(s, locale)
}

/** The day inside a sentence: "hoy", "mañana", "el jueves", "el 18 ene". */
export function fmtOn(s: ISODate, locale: string, today = todayISO()): string {
  const diff = diffDays(s, today)
  if (diff === 0) return 'hoy'
  if (diff === 1) return 'mañana'
  if (diff === -1) return 'ayer'
  return `el ${diff > 1 && diff < 7 ? dtf(locale, { weekday: 'long' }).format(parseISO(s)) : fmtDay(s, locale)}`
}

export function fmtLongDay(s: ISODate, locale: string): string {
  return capitalize(dtf(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(parseISO(s)))
}

export function fmtMonth(s: ISODate, locale: string, short = false): string {
  const d = parseISO(s)
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return capitalize(
    clean(dtf(locale, { month: short ? 'short' : 'long', ...(sameYear && short ? {} : { year: 'numeric' }) }).format(d)),
  )
}

export function fmtPeriod(p: Period, locale: string, startDay = 1): string {
  if (startDay === 1) return fmtMonth(p.start, locale)
  return `${fmtDay(p.start, locale, false)} – ${fmtDay(p.end, locale, false)}`
}
/** The period without its year, where the year goes without saying: «Diciembre», «15 dic – 14 ene». */
export const fmtPeriodName = (p: Period, locale: string, startDay = 1) => fmtPeriod(p, locale, startDay).replace(/ \d{4}$/, '')

export function weekdayShort(i: number, locale: string): string {
  // 2024-01-01 was a Monday
  const d = new Date(2024, 0, 1 + ((i + 6) % 7), 12)
  return capitalize(clean(dtf(locale, { weekday: 'narrow' }).format(d)))
}

export function capitalize(s: string): string {
  return s ? s[0].toLocaleUpperCase() + s.slice(1) : s
}
