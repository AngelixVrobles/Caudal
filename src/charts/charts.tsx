import { useEffect, useId, useRef, useState, type ReactNode, type KeyboardEvent } from 'react'
import { useSettings } from '../data/store'
import { fmtMoney } from '../lib/money'
import { fmtDay, fmtMonth, type ISODate } from '../lib/dates'

// --- shared ------------------------------------------------------------------------

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const cw = Math.floor(entries[0].contentRect.width)
      setW((prev) => (Math.abs(prev - cw) > 1 ? cw : prev))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    max = min + 1
  }
  const span = max - min
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / mag
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const out: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v))
  return out
}

function useFmt(currency?: string) {
  const s = useSettings()
  const cur = currency ?? s.baseCurrency
  return {
    money: (c: number) => fmtMoney(c, cur, s.locale),
    compact: (c: number) => fmtMoney(c, cur, s.locale, { compact: true }),
    day: (d: ISODate) => fmtDay(d, s.locale, false),
    month: (d: ISODate) => fmtMonth(d, s.locale, true).split(' ')[0].toLowerCase(),
    locale: s.locale,
  }
}

/** How wide a text is drawn: labels get the room they need, and no more. */
let ink: CanvasRenderingContext2D | null | undefined
function textWidth(text: string, bold = false): number {
  if (ink === undefined) ink = document.createElement('canvas').getContext('2d')
  if (!ink) return text.length * 6.8
  ink.font = `${bold ? 600 : 400} 12px "Inter Variable", system-ui, sans-serif`
  return ink.measureText(text).width
}
/** Room for the figures beside the axis: the widest one fits whole, with its gap. */
const axisRoom = (labels: string[]) => Math.ceil(Math.max(...labels.map((l) => textWidth(l)))) + 10

/** The name, cut with «…» where it stops fitting. */
function fitName(name: string, max: number): string {
  if (textWidth(name, true) <= max) return name
  let t = name
  while (t.length > 1 && textWidth(`${t}…`, true) > max) t = t.slice(0, -1).trimEnd()
  return `${t}…`
}

/** A chart's canvas. Safari cuts whatever leaves an svg with round corners, so only its focus ring has them. */
const PLOT = 'block overflow-visible outline-none focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--c-focus)]'

function Tip({ x, y, children, width }: { x: number; y: number; children: ReactNode; width: number }) {
  const left = Math.max(70, Math.min(width - 70, x))
  return (
    <div className="tip" style={{ left, top: y }}>
      {children}
    </div>
  )
}

/** Rounded top corners only (4px data end, anchored to the baseline). */
function barPath(x: number, y: number, w: number, h: number, r = 4): string {
  if (h <= 0 || w <= 0) return ''
  const rr = Math.min(r, w / 2, h)
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

function keyNav(e: KeyboardEvent, n: number, i: number | null, set: (v: number | null) => void) {
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault()
    set(i === null ? 0 : Math.min(n - 1, i + 1))
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault()
    set(i === null ? n - 1 : Math.max(0, i - 1))
  } else if (e.key === 'Escape') set(null)
}

export function Legend({ items }: { items: { label: string; color: string; value?: ReactNode }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-mute">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: it.color }} aria-hidden="true" />
          <span>{it.label}</span>
          {it.value !== undefined ? <span className="font-semibold text-ink">{it.value}</span> : null}
        </li>
      ))}
    </ul>
  )
}

// --- grouped columns (cash flow) ------------------------------------------------------

export interface ColumnGroup {
  label: string
  title: string
  values: number[]
}

export function Columns({ groups, series, height = 220, ariaLabel, currency }: { groups: ColumnGroup[]; series: { label: string; color: string }[]; height?: number; ariaLabel: string; currency?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const f = useFmt(currency)
  const [hi, setHi] = useState<number | null>(null)
  const padB = 26
  const padT = 8
  const max = Math.max(1, ...groups.flatMap((g) => g.values))
  const ticks = niceTicks(0, max, 3)
  const padL = axisRoom(ticks.map(f.compact))
  const top = ticks[ticks.length - 1]
  const plotH = height - padB - padT
  const plotW = Math.max(0, width - padL)
  const gw = groups.length ? plotW / groups.length : 0
  const bw = Math.max(4, Math.min(16, (gw - 14) / series.length - 2))
  const y = (v: number) => padT + plotH - (v / top) * plotH
  const showEvery = gw < 34 ? Math.ceil(34 / Math.max(gw, 1)) : 1
  return (
    <div ref={ref} className="relative select-none" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} tabIndex={0} onKeyDown={(e) => keyNav(e, groups.length, hi, setHi)} onBlur={() => setHi(null)} className={PLOT}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--c-axis)' : 'var(--c-grid)'} strokeWidth={1} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--c-faint)] text-[11px] num">
                {f.compact(t)}
              </text>
            </g>
          ))}
          {groups.map((g, i) => {
            const cx = padL + gw * i + gw / 2
            const totalW = series.length * bw + (series.length - 1) * 2
            return (
              <g key={g.title} onPointerEnter={() => setHi(i)} onPointerLeave={() => setHi(null)}>
                <rect x={padL + gw * i} y={padT} width={gw} height={plotH} fill={hi === i ? 'var(--c-raised)' : 'transparent'} opacity={0.6} rx={6} />
                {g.values.map((v, si) => (
                  <path key={si} d={barPath(cx - totalW / 2 + si * (bw + 2), y(v), bw, y(0) - y(v))} fill={series[si].color} opacity={hi === null || hi === i ? 1 : 0.45} />
                ))}
                {i % showEvery === 0 ? (
                  <text x={cx} y={height - 6} textAnchor="middle" className={`text-[11px] ${hi === i ? 'fill-[var(--c-ink)] font-semibold' : 'fill-[var(--c-faint)]'}`}>
                    {g.label}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
      )}
      {hi !== null && groups[hi] ? (
        <Tip x={padL + gw * hi + gw / 2} y={y(Math.max(...groups[hi].values))} width={width}>
          <div className="mb-1 font-semibold">{groups[hi].title}</div>
          {series.map((s, si) => (
            <div key={s.label} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.label}
              </span>
              <span className="num font-semibold">{f.money(groups[hi].values[si])}</span>
            </div>
          ))}
          {series.length === 2 ? (
            <div className="mt-1 flex justify-between gap-4 border-t border-current/20 pt-1">
              <span>Neto</span>
              <span className="num font-semibold">{f.money(groups[hi].values[0] - groups[hi].values[1])}</span>
            </div>
          ) : null}
        </Tip>
      ) : null}
    </div>
  )
}

// --- line / area (forecast, net worth) ---------------------------------------------------

export function LineArea({
  points,
  height = 200,
  color = 'var(--c-s1)',
  ariaLabel,
  markToday = true,
  markMin = false,
  zeroLine = true,
  labelFor,
}: {
  points: { date: ISODate; value: number }[]
  height?: number
  color?: string
  ariaLabel: string
  markToday?: boolean
  markMin?: boolean
  zeroLine?: boolean
  labelFor?: (d: ISODate) => string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const f = useFmt()
  const gid = useId().replace(/:/g, '')
  const [hi, setHi] = useState<number | null>(null)
  const padB = 24
  const padT = 14
  const vals = points.map((p) => p.value)
  const lo = Math.min(0, ...vals)
  const hiV = Math.max(...vals, 1)
  const ticks = niceTicks(zeroLine ? lo : Math.min(...vals), hiV, 3)
  const padL = axisRoom(ticks.map(f.compact))
  const tMin = ticks[0]
  const tMax = ticks[ticks.length - 1]
  const plotH = height - padB - padT
  const plotW = Math.max(1, width - padL - 6)
  const x = (i: number) => padL + (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW)
  const y = (v: number) => padT + plotH - ((v - tMin) / (tMax - tMin || 1)) * plotH
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('')
  const area = points.length ? `${d}L${x(points.length - 1)},${y(Math.max(tMin, 0))}L${x(0)},${y(Math.max(tMin, 0))}Z` : ''
  let minI = 0
  vals.forEach((v, i) => {
    if (v < vals[minI]) minI = i
  })
  const pick = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect()
    const px = clientX - r.left
    const i = Math.round(((px - padL) / plotW) * (points.length - 1))
    setHi(Math.max(0, Math.min(points.length - 1, i)))
  }
  const xLabels = points.length > 1 ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [0]
  return (
    <div ref={ref} className="relative select-none touch-pan-y" style={{ height }}>
      {width > 0 && points.length > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          className={PLOT}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
          onPointerLeave={() => setHi(null)}
          onKeyDown={(e) => keyNav(e, points.length, hi, setHi)}
          onBlur={() => setHi(null)}
        >
          <defs>
            <linearGradient id={`g${gid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.28} />
              <stop offset="1" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 && tMin < 0 ? 'var(--c-neg)' : 'var(--c-grid)'} strokeWidth={1} opacity={t === 0 && tMin < 0 ? 0.7 : 1} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--c-faint)] text-[11px] num">
                {f.compact(t)}
              </text>
            </g>
          ))}
          <path d={area} fill={`url(#g${gid})`} />
          <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {markToday ? <circle cx={x(0)} cy={y(points[0].value)} r={4.5} fill={color} stroke="var(--c-surface)" strokeWidth={2} /> : null}
          {markMin && minI > 0 ? (
            <g>
              <circle cx={x(minI)} cy={y(vals[minI])} r={4.5} fill={vals[minI] < 0 ? 'var(--c-neg)' : 'var(--c-ink)'} stroke="var(--c-surface)" strokeWidth={2} />
              <text
                x={x(minI)}
                y={y(vals[minI]) > height * 0.55 ? y(vals[minI]) - 12 : y(vals[minI]) + 20}
                textAnchor={x(minI) > width - 80 ? 'end' : x(minI) < padL + 60 ? 'start' : 'middle'}
                className="fill-[var(--c-mute)] text-[11px] font-semibold num"
              >
                Mínimo {f.compact(vals[minI])}
              </text>
            </g>
          ) : null}
          {xLabels.map((i) => (
            <text key={i} x={x(i)} y={height - 5} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} className="fill-[var(--c-faint)] text-[11px]">
              {i === 0 && markToday ? 'Hoy' : (labelFor ?? f.day)(points[i].date)}
            </text>
          ))}
          {hi !== null ? (
            <g pointerEvents="none">
              <line x1={x(hi)} x2={x(hi)} y1={padT} y2={padT + plotH} stroke="var(--c-axis)" strokeWidth={1} />
              <circle cx={x(hi)} cy={y(points[hi].value)} r={5} fill={color} stroke="var(--c-surface)" strokeWidth={2} />
            </g>
          ) : null}
        </svg>
      )}
      {hi !== null && points[hi] ? (
        <Tip x={x(hi)} y={y(points[hi].value)} width={width}>
          <div className="font-semibold">{(labelFor ?? f.day)(points[hi].date)}</div>
          <div className="num">{f.money(points[hi].value)}</div>
        </Tip>
      ) : null}
    </div>
  )
}

// --- sparkline -------------------------------------------------------------------------------

export function Sparkline({ values, color = 'var(--c-s1)', width = 96, height = 32 }: { values: number[]; color?: string; width?: number; height?: number }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const y = (v: number) => height - 3 - ((v - min) / (max - min || 1)) * (height - 6)
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * (width - 4) + 2).toFixed(1)},${y(v).toFixed(1)}`).join('')
  return (
    <svg width={width} height={height} aria-hidden="true" className="block">
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// --- ring (goal progress) ------------------------------------------------------------------------

export function Ring({ pct, size = 64, stroke = 7, color = 'var(--c-s1)', children }: { pct: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(1, pct))
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--c-track)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} className="transition-[stroke-dasharray] duration-700 ease-out" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  )
}

// --- tall segmented bar (part to whole, ≤ 6 segments) ---------------------------------------------

export function SegmentBar({ parts, height = 14, ariaLabel }: { parts: { label: string; value: number; color: string }[]; height?: number; ariaLabel: string }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0)
  return (
    <div className="flex w-full gap-[2px] overflow-hidden rounded-full" style={{ height }} role="img" aria-label={ariaLabel}>
      {total > 0 ? (
        parts
          .filter((p) => p.value > 0)
          .map((p) => <div key={p.label} className="h-full first:rounded-l-full last:rounded-r-full transition-[flex-grow] duration-500" style={{ flexGrow: p.value, flexBasis: 0, background: p.color }} title={p.label} />)
      ) : (
        <div className="h-full w-full" style={{ background: 'var(--c-track)' }} />
      )}
    </div>
  )
}

// --- calendar heatmap ----------------------------------------------------------------------------

export function Heatmap({ start, end, values, ariaLabel }: { start: ISODate; end: ISODate; values: Map<ISODate, number>; ariaLabel: string }) {
  const f = useFmt()
  const [hi, setHi] = useState<ISODate | null>(null)
  const days: ISODate[] = []
  {
    const s = new Date(start + 'T12:00:00')
    const e = new Date(end + 'T12:00:00')
    for (const d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
      days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
    }
  }
  const sorted = [...values.values()].filter((v) => v > 0).sort((a, b) => a - b)
  const q = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0)
  const steps = [q(0.2), q(0.4), q(0.6), q(0.8)]
  const level = (v: number) => (v <= 0 ? 0 : v <= steps[0] ? 1 : v <= steps[1] ? 2 : v <= steps[2] ? 3 : v <= steps[3] ? 4 : 5)
  const mix = [0, 18, 34, 52, 72, 100]
  const firstDow = (new Date(start + 'T12:00:00').getDay() + 6) % 7
  const heads = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do']
  return (
    <div className="mx-auto w-full max-w-[340px]">
      <div className="grid grid-cols-7 gap-1.5" role="group" aria-label={ariaLabel}>
        {heads.map((h, i) => (
          <div key={i} className="pb-1 text-center text-[11px] font-semibold text-faint" aria-hidden="true">
            {h}
          </div>
        ))}
        {Array.from({ length: firstDow }).map((_, i) => (
          <div key={`e${i}`} aria-hidden="true" />
        ))}
        {days.map((d, i) => {
          const v = values.get(d) ?? 0
          const l = level(v)
          // The month, where it starts: a 3 alone does not say of which one.
          const month = i === 0 || d.endsWith('-01')
          return (
            <button
              type="button"
              key={d}
              data-l={l}
              className="hm-cell relative aspect-square min-h-[28px] rounded-[8px] text-[11px] font-semibold transition-transform hover:scale-[1.06] focus-visible:scale-[1.06]"
              style={{ background: l === 0 ? 'var(--c-track)' : `color-mix(in oklab, var(--c-s1) ${mix[l]}%, var(--c-surface))` }}
              aria-label={`${f.day(d)}: ${v > 0 ? f.money(v) : 'sin gastos'}`}
              onPointerEnter={() => setHi(d)}
              onPointerLeave={() => setHi(null)}
              onFocus={() => setHi(d)}
              onBlur={() => setHi(null)}
            >
              {Number(d.slice(8))}{' '}
              {month ? <span className="block text-[10px] leading-none">{f.month(d)}</span> : null}
            </button>
          )
        })}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 text-[12px] text-mute" aria-live="polite">
        <span>{hi ? `${f.day(hi)} · ${(values.get(hi) ?? 0) > 0 ? f.money(values.get(hi) ?? 0) : 'sin gastos'}` : 'Toca un día para ver cuánto gastaste'}</span>
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          Menos
          {mix.slice(1).map((m, i) => (
            <span key={i} className="inline-block h-3 w-3 rounded-[3px]" style={{ background: `color-mix(in oklab, var(--c-s1) ${m}%, var(--c-surface))` }} />
          ))}
          Más
        </span>
      </div>
    </div>
  )
}

// --- sankey (income → groups → categories) ------------------------------------------------------------

export interface SankeyNode {
  id: string
  label: string
  value: number
  color: string
  col: 0 | 1 | 2
}
export interface SankeyLink {
  from: string
  to: string
  value: number
  color: string
}

export function Sankey({ nodes, links, height = 360, ariaLabel }: { nodes: SankeyNode[]; links: SankeyLink[]; height?: number; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const f = useFmt()
  const [hi, setHi] = useState<number | null>(null)
  const nodeW = 10
  const gap = 10
  const pad = 8
  const cols = [0, 1, 2].map((c) => nodes.filter((n) => n.col === c))
  // On a phone the labels go inside, over the flows, and the middle ones stay in the legend.
  const narrow = width < 520
  // Figures of equal width take a little more than what the canvas measures.
  const amountW = (n: SankeyNode) => textWidth(f.compact(n.value)) + 14
  const side = (c: 0 | 2) => (narrow ? 0 : Math.min(width * 0.3, Math.max(0, ...cols[c].map((n) => textWidth(n.label, true) + amountW(n))) + pad))
  const colX = [side(0), 0, width - side(2) - nodeW]
  colX[1] = (colX[0] + colX[2]) / 2
  const pos = new Map<string, { x: number; y: number; h: number; inOff: number; outOff: number }>()
  const maxTotal = Math.max(1, ...cols.map((c) => c.reduce((s, n) => s + n.value, 0)))
  const maxCount = Math.max(...cols.map((c) => c.length))
  const k = (height - gap * (maxCount - 1)) / maxTotal
  cols.forEach((col, ci) => {
    const total = col.reduce((s, n) => s + n.value, 0) * k + gap * (col.length - 1)
    let y = (height - total) / 2
    for (const n of col) {
      const h = Math.max(2, n.value * k)
      pos.set(n.id, { x: colX[ci], y, h, inOff: 0, outOff: 0 })
      y += h + gap
    }
  })
  const paths = links.map((l) => {
    const a = pos.get(l.from)
    const b = pos.get(l.to)
    if (!a || !b) return null
    const h = Math.max(1, l.value * k)
    const y0 = a.y + a.outOff
    const y1 = b.y + b.inOff
    a.outOff += h
    b.inOff += h
    const x0 = a.x + nodeW
    const x1 = b.x
    const mx = (x0 + x1) / 2
    return { d: `M${x0},${y0}C${mx},${y0} ${mx},${y1} ${x1},${y1}V${y1 + h}C${mx},${y1 + h} ${mx},${y0 + h} ${x0},${y0 + h}Z`, l, mid: { x: mx, y: (y0 + y1) / 2 + h / 2 } }
  })
  // Each label at the height of its node, moved just enough to keep a line apart from its neighbours.
  const labels = cols.flatMap((col, c) => {
    if (narrow && c === 1) return []
    const line = 16
    const ys = col.map((n) => pos.get(n.id)!.y + pos.get(n.id)!.h / 2)
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + line)
    for (let i = ys.length - 1, floor = height - line / 2; i >= 0; i--, floor -= line) ys[i] = Math.min(ys[i], floor)
    const toLeft = narrow ? c === 2 : c === 0
    const between = colX[1] - colX[0] - nodeW - pad * 2
    const room = narrow || c === 1 ? between : side(c as 0 | 2) - pad
    // The names matter more: where they do not all fit with their amounts, the amounts stay in the tooltip and the table.
    const amounts = !narrow || col.every((n) => textWidth(n.label, true) + amountW(n) <= room)
    return col.map((n, i) => ({
      n,
      y: ys[i],
      x: toLeft ? colX[c] - pad : colX[c] + nodeW + pad,
      toLeft,
      name: fitName(n.label, amounts ? room - amountW(n) : room),
      amount: amounts ? f.compact(n.value) : null,
    }))
  })
  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} tabIndex={0} className={PLOT} onKeyDown={(e) => keyNav(e, links.length, hi, setHi)} onBlur={() => setHi(null)}>
          {paths.map((p, i) =>
            p ? <path key={i} d={p.d} fill={p.l.color} opacity={hi === null ? 0.32 : hi === i ? 0.7 : 0.12} onPointerEnter={() => setHi(i)} onPointerLeave={() => setHi(null)} className="transition-opacity duration-150" /> : null,
          )}
          {nodes.map((n) => {
            const p = pos.get(n.id)
            return p ? <rect key={n.id} x={p.x} y={p.y} width={nodeW} height={p.h} rx={3} fill={n.color} /> : null
          })}
          {labels.map((l) => (
            <text key={`t${l.n.id}`} x={l.x} y={l.y} dy="0.32em" textAnchor={l.toLeft ? 'end' : 'start'} className="pointer-events-none fill-[var(--c-ink)] text-[12px]">
              <tspan className="font-semibold">{l.name}</tspan>
              {l.amount ? (
                <tspan className="num fill-[var(--c-mute)]" dx={6}>
                  {l.amount}
                </tspan>
              ) : null}
            </text>
          ))}
        </svg>
      )}
      {hi !== null && paths[hi] ? (
        <Tip x={paths[hi]!.mid.x} y={paths[hi]!.mid.y} width={width}>
          <div className="font-semibold">
            {nodes.find((n) => n.id === links[hi].from)?.label} → {nodes.find((n) => n.id === links[hi].to)?.label}
          </div>
          <div className="num">{f.money(links[hi].value)}</div>
        </Tip>
      ) : null}
    </div>
  )
}

// --- card with a table-view twin ------------------------------------------------------------------

export function ChartCard({ title, sub, children, table, legend, actions }: { title: string; sub?: ReactNode; children: ReactNode; table?: { head: string[]; rows: (string | number)[][] }; legend?: ReactNode; actions?: ReactNode }) {
  const [showTable, setShowTable] = useState(false)
  const id = useId()
  return (
    <section className="card" aria-labelledby={id}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={id} className="text-[19px] leading-tight">
            {title}
          </h2>
          {sub ? <div className="mt-1 text-sm text-mute">{sub}</div> : null}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          {table ? (
            <button type="button" className="chip" aria-pressed={showTable} onClick={() => setShowTable(!showTable)}>
              {showTable ? 'Ver gráfica' : 'Ver tabla'}
            </button>
          ) : null}
        </div>
      </div>
      {legend && !showTable ? <div className="mb-3">{legend}</div> : null}
      {showTable && table ? (
        <div className="scroll-x -mx-1">
          <table className="w-full min-w-[320px] text-left text-sm">
            <thead>
              <tr className="text-mute">
                {table.head.map((h, i) => (
                  <th key={h} className={`py-2 px-1 font-semibold ${i ? 'text-right' : ''}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className="border-t border-divider">
                  {r.map((c, j) => (
                    <td key={j} className={`py-2 px-1 ${j ? 'text-right num money-sensitive' : ''}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </section>
  )
}
