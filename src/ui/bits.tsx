import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Icon } from './Icon'
import { colorOf } from '../data/defaults'

export function Tile({ icon, color, size = 40, className = '' }: { icon: string; color?: string; size?: number; className?: string }) {
  const c = colorOf(color)
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full ${className}`}
      style={{ width: size, height: size, background: `color-mix(in oklab, ${c} 18%, transparent)`, color: c }}
      aria-hidden="true"
    >
      <Icon name={icon} size={Math.round(size * 0.48)} />
    </span>
  )
}

/** A person's initials in a circle: for people, where an icon would say nothing. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('')
  return (
    <span className="grid shrink-0 place-items-center rounded-full bg-raised font-semibold" style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }} aria-hidden="true">
      {letters || '?'}
    </span>
  )
}

export function SectionHead({ title, action, id }: { title: string; action?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 id={id} className="text-[19px] leading-tight">
        {title}
      </h2>
      {action}
    </div>
  )
}

export function LinkButton({ children, onClick, label }: { children: ReactNode; onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="-mr-2 inline-flex min-h-[36px] shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-2 text-sm font-semibold text-link hover:bg-raised">
      {children}
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  )
}

export function Empty({ icon, title, body, children }: { icon: string; title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <Tile icon={icon} color="blue" size={56} />
      <h3 className="mt-4 text-lg">{title}</h3>
      {body ? <p className="mt-1 max-w-[42ch] text-sm text-mute">{body}</p> : null}
      {children ? <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  )
}

/** A horizontal meter: track + fill, status colour only when it means something. */
export function Meter({ value, max, tone = 'brand', label, height = 8, marker }: { value: number; max: number; tone?: 'brand' | 'pos' | 'warn' | 'neg' | 'ink'; label?: string; height?: number; marker?: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : value > 0 ? 1 : 0
  const fill = tone === 'pos' ? 'var(--c-pos)' : tone === 'warn' ? 'var(--c-warn)' : tone === 'neg' ? 'var(--c-neg)' : tone === 'ink' ? 'var(--c-ink)' : 'var(--c-s1)'
  return (
    <div className="relative w-full overflow-hidden rounded-full" style={{ height, background: 'var(--c-track)' }} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)} aria-label={label}>
      <div className="h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${pct * 100}%`, background: fill }} />
      {marker !== undefined && marker > 0 && marker < 1 ? <div className="absolute top-0 h-full w-[2px] bg-canvas" style={{ left: `${marker * 100}%` }} aria-hidden="true" /> : null}
    </div>
  )
}

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-7">
      <div>
        <h1 className="display text-[30px] sm:text-[40px]">{title}</h1>
        {sub ? <div className="mt-1.5 text-[15px] text-mute">{sub}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  )
}

/** A figure with its label; `bare`, without a box, for the ones that already sit in a card. */
export function Stat({ label, children, sub, bare }: { label: string; children: ReactNode; sub?: ReactNode; bare?: boolean }) {
  return (
    <div className={`@container min-w-0 ${bare ? '' : 'card-tight'}`}>
      <div className="eyebrow">{label}</div>
      <div className="fit mt-1.5 text-[length:clamp(14px,18cqi,22px)] font-semibold leading-tight">{children}</div>
      {sub ? <div className="mt-1 text-[13px] text-mute">{sub}</div> : null}
    </div>
  )
}
