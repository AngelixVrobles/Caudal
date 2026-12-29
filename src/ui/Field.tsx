import { useId, useRef, useState, type ChangeEvent, type FocusEvent, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useSettings } from '../data/store'
import { parseAmount, currencyDecimals } from '../lib/money'

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="block">
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-[13px] font-medium text-neg" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="hint mt-1.5">{hint}</p>
      ) : null}
    </div>
  )
}

function centsToText(cents: number | null | undefined, currency: string, locale: string, useGrouping = false): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return ''
  const dec = currencyDecimals(currency)
  const v = cents / 100
  // "120.50", never "120.5": cents are written whole or not at all.
  return new Intl.NumberFormat(locale, { minimumFractionDigits: cents % 100 ? dec : 0, maximumFractionDigits: dec, useGrouping }).format(v)
}

/** The text of an amount box: as typed while you write, with its thousands apart («27,600») once you leave it. */
export function useAmountText(value: number | null, cur: string, onChange: (cents: number | null) => void, autoFocus = false) {
  const { locale } = useSettings()
  // The amount its window opened with is there to be replaced: the first focus selects it whole, or on a phone the first tap.
  const fresh = useRef(autoFocus)
  const [text, setText] = useState(() => centsToText(value, cur, locale))
  const [last, setLast] = useState(value)
  const [editing, setEditing] = useState(false)
  if (value !== last) {
    setLast(value)
    if (value !== parseAmount(text)) setText(centsToText(value, cur, locale))
  }
  return {
    value: editing || value === null ? text : centsToText(value, cur, locale, true),
    onFocus: (e: FocusEvent<HTMLInputElement>) => {
      const el = e.currentTarget
      // Tab selects the whole amount, so that typing replaces it. Taking the commas out drops that selection: put it
      // back. It waits for the event to end because only then is the selection in place.
      queueMicrotask(() => {
        if (document.activeElement !== el) return
        // A tap puts the cursor where it lands, and only after this: it is dealt with in onClick.
        const opened = fresh.current && !el.matches(':active')
        if (opened) fresh.current = false
        const whole = el.value !== '' && (opened || (el.selectionStart === 0 && el.selectionEnd === el.value.length))
        flushSync(() => setEditing(true))
        if (whole) el.select()
      })
    },
    onClick: (e: MouseEvent<HTMLInputElement>) => {
      if (!fresh.current) return
      fresh.current = false
      e.currentTarget.select()
    },
    onBlur: () => setEditing(false),
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const t = e.target.value.replace(/[^\d.,\s-]/g, '')
      setText(t)
      const c = parseAmount(t)
      setLast(c)
      onChange(c)
    },
  }
}

/** Amount entry: free typing, parsed on every change, currency shown as a prefix. */
export function AmountInput({
  id,
  value,
  onChange,
  currency,
  autoFocus,
  large,
  placeholder = '0',
  ariaLabel,
  ariaInvalid,
}: {
  id?: string
  value: number | null
  onChange: (cents: number | null) => void
  currency?: string
  autoFocus?: boolean
  large?: boolean
  placeholder?: string
  ariaLabel?: string
  ariaInvalid?: boolean
}) {
  const s = useSettings()
  const cur = currency ?? s.baseCurrency
  const box = useAmountText(value, cur, onChange, autoFocus)
  return (
    <div className={`input flex items-center gap-2 ${large ? 'min-h-[64px]' : ''}`}>
      <span className={`shrink-0 text-mute font-semibold ${large ? 'text-xl' : 'text-sm'}`}>{cur}</span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        autoFocus={autoFocus}
        data-autofocus={autoFocus ? '' : undefined}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        className={`num w-full bg-transparent outline-none ${large ? 'display text-[34px]' : 'text-base'}`}
        placeholder={placeholder}
        {...box}
      />
    </div>
  )
}

/** What one unit of another currency is worth. Without it that account would be added up as if it were base money. */
export function RateField({ id, code, value, onChange, error }: { id: string; code: string; value: string; onChange: (v: string) => void; error?: string }) {
  const s = useSettings()
  return (
    <Field label={`¿A cómo está el ${code}?`} htmlFor={id} error={error} hint="Para sumarlo con lo demás. La puedes cambiar en Ajustes.">
      <div className="input flex items-center gap-2">
        <span className="shrink-0 text-sm font-semibold text-mute">1 {code} =</span>
        <input id={id} inputMode="decimal" autoComplete="off" className="num w-full bg-transparent outline-none" value={value} placeholder="0.00" aria-invalid={!!error || undefined} onChange={(e) => onChange(e.target.value.replace(/[^\d.,\s]/g, ''))} />
        <span className="shrink-0 text-sm font-semibold text-mute">{s.baseCurrency}</span>
      </div>
    </Field>
  )
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: ReactNode }) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div>
        <div id={id} className="font-medium">
          {label}
        </div>
        {description ? <div className="text-sm text-mute">{description}</div> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        onClick={() => onChange(!checked)}
        className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-brand' : 'bg-raised'}`}
      >
        <span className={`absolute left-0 top-[3px] h-6 w-6 rounded-full bg-white transition-transform duration-200 ${checked ? 'translate-x-[23px]' : 'translate-x-[3px]'}`} />
      </button>
    </div>
  )
}

export function Segmented<T extends string>({ value, onChange, options, label, className = '' }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; className?: string }) {
  return (
    <div className={`seg ${className}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
