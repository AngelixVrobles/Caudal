import type { ReactNode } from 'react'
import { colorOf } from '../data/defaults'

/** Caudal's currents across the whole card: the same wave as the logo, one line after another. */
const WAVE = Array.from({ length: 9 }, (_, i) => `M-20 ${i * 27 + 6}c36-30 74-30 110 0s74 30 110 0 74-30 110 0 74 30 110 0`)

/** A credit card drawn as one: its colour, deep enough for white text, with its name and last digits. */
export function Plastic({ name, last4, color, currencies, action, children }: { name: ReactNode; last4?: string; color?: string; currencies: string[]; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="relative isolate mx-auto flex aspect-[1.586] w-full max-w-[380px] flex-col overflow-hidden rounded-[20px] p-5 text-white" style={{ background: `color-mix(in oklab, ${colorOf(color)} 46%, #06080a)` }}>
      <svg className="absolute inset-0 -z-10 h-full w-full" viewBox="0 0 360 227" preserveAspectRatio="xMidYMid slice" fill="none" stroke="#fff" strokeWidth="1.5" aria-hidden="true">
        {WAVE.map((d, i) => (
          <path key={d} d={d} opacity={0.05 + i * 0.014} />
        ))}
      </svg>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">{name}</div>
        {action}
      </div>
      <div className="mt-auto">{children}</div>
      <div className="mt-3 flex items-end justify-between gap-3 text-[14px] font-medium text-white/85">
        <span className="num tracking-[0.08em]">
          {last4 ? (
            <>
              <span aria-hidden="true">•••• </span>
              <span className="sr-only">Terminada en </span>
              {last4}
            </>
          ) : null}
        </span>
        <span translate="no">{currencies.join(' · ')}</span>
      </div>
    </div>
  )
}

/** The same card, small, for lists. */
export function PlasticChip({ color, size = 40 }: { color?: string; size?: number }) {
  return (
    <span className="relative isolate grid shrink-0 place-items-center overflow-hidden rounded-[7px]" style={{ width: size, height: Math.round(size / 1.45), background: `color-mix(in oklab, ${colorOf(color)} 60%, #06080a)` }} aria-hidden="true">
      <svg viewBox="0 0 40 28" className="absolute inset-0 h-full w-full" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round">
        <path d="M6 18c4.7-3.6 9.3-3.6 14 0s9.3 3.6 14 0" opacity="0.8" />
        <path d="M6 23c4.7-3.6 9.3-3.6 14 0s9.3 3.6 14 0" opacity="0.4" />
      </svg>
    </span>
  )
}
