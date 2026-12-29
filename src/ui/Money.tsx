import type { CSSProperties } from 'react'
import { useSettings } from '../data/store'
import { fmtMoney, moneyParts, type FmtOpts } from '../lib/money'

interface Props extends FmtOpts {
  cents: number
  currency?: string
  className?: string
  tone?: 'auto' | 'pos' | 'neg' | 'none'
}

/** An amount: tabular figures, a real minus sign, blurred in privacy mode. `--n`, its length, lets `.fit` size it to its box. */
export function Money({ cents, currency, className = '', tone = 'none', ...o }: Props) {
  const s = useSettings()
  const cur = currency ?? s.baseCurrency
  const t = tone === 'auto' ? (cents > 0 ? 'text-pos' : cents < 0 ? 'text-neg' : '') : tone === 'pos' ? 'text-pos' : tone === 'neg' ? 'text-neg' : ''
  const text = fmtMoney(cents, cur, s.locale, o)
  return (
    <span className={`num money-sensitive shrink-0 whitespace-nowrap ${t} ${className}`} style={{ '--n': text.length } as CSSProperties}>
      {text}
    </span>
  )
}

/**
 * Hero figure: proportional digits, smaller decimals. With `fit` it takes the size in `--max`, or a smaller one when
 * the amount is long, so that it always fits its box (a size container).
 */
export function BigMoney({ cents, currency, className = '', decimals = true, fit }: { cents: number; currency?: string; className?: string; decimals?: boolean; fit?: boolean }) {
  const s = useSettings()
  const cur = currency ?? s.baseCurrency
  const p = moneyParts(decimals ? cents : Math.round(cents / 100) * 100, cur, s.locale)
  const chars = p.sign.length + p.main.length + p.tail.length + (decimals ? p.frac.length / 2 : 0)
  return (
    <span className={`display money-sensitive whitespace-nowrap ${className}`} style={fit ? { fontSize: `clamp(20px, ${(180 / chars).toFixed(1)}cqi, var(--max))` } : undefined}>
      {p.sign}
      {p.main}
      {decimals && p.frac ? <span className="text-[0.5em] align-baseline opacity-80 ml-[1px]">{p.frac}</span> : null}
      {p.tail}
    </span>
  )
}

export function useMoney() {
  const s = useSettings()
  return (cents: number, o: FmtOpts & { currency?: string } = {}) => fmtMoney(cents, o.currency ?? s.baseCurrency, s.locale, o)
}
