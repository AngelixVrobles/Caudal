import { useSettings } from '../data/store'
import { fmtMoney, moneyParts, type FmtOpts } from '../lib/money'

interface Props extends FmtOpts {
  cents: number
  currency?: string
  className?: string
  tone?: 'auto' | 'pos' | 'neg' | 'none'
}

/** An amount: tabular figures, a real minus sign, blurred in privacy mode. */
export function Money({ cents, currency, className = '', tone = 'none', ...o }: Props) {
  const s = useSettings()
  const cur = currency ?? s.baseCurrency
  const t = tone === 'auto' ? (cents > 0 ? 'text-pos' : cents < 0 ? 'text-neg' : '') : tone === 'pos' ? 'text-pos' : tone === 'neg' ? 'text-neg' : ''
  return <span className={`num money-sensitive whitespace-nowrap ${t} ${className}`}>{fmtMoney(cents, cur, s.locale, o)}</span>
}

/** Hero figure: proportional digits, smaller decimals. */
export function BigMoney({ cents, currency, className = '', decimals = true }: { cents: number; currency?: string; className?: string; decimals?: boolean }) {
  const s = useSettings()
  const cur = currency ?? s.baseCurrency
  const p = moneyParts(decimals ? cents : Math.round(cents / 100) * 100, cur, s.locale)
  return (
    <span className={`display money-sensitive whitespace-nowrap ${className}`}>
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
