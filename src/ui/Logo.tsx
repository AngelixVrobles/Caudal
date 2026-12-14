/** Caudal's mark: an electric-blue tile with three currents. */
export function Logo({ size = 32, word = false, className = '' }: { size?: number; word?: boolean; className?: string }) {
  const wave = (y: number) => `M7.5 ${y}c2.8-2.4 5.7-2.4 8.5 0s5.7 2.4 8.5 0`
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
        <rect width="32" height="32" rx="9" fill="#3d5cf5" />
        <g stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round">
          <path d={wave(11.5)} />
          <path d={wave(16.5)} opacity="0.85" />
          <path d={wave(21.5)} opacity="0.7" />
        </g>
      </svg>
      {word ? <span className="display text-[22px] tracking-[-0.03em]" translate="no">Caudal</span> : null}
    </span>
  )
}
