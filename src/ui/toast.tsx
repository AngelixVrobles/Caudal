import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { CircleCheck, CircleAlert, Info, X } from 'lucide-react'
import { useTopLayer } from '../app/layers'

export interface Toast {
  id: number
  text: string
  tone: 'ok' | 'error' | 'info'
  action?: { label: string; run: () => void }
  ms: number
}

let toasts: Toast[] = []
let seq = 0
const subs = new Set<() => void>()
const emit = () => {
  for (const f of subs) f()
}

export function toast(text: string, o: { tone?: Toast['tone']; action?: Toast['action']; ms?: number } = {}) {
  const t: Toast = { id: ++seq, text, tone: o.tone ?? 'ok', action: o.action, ms: o.ms ?? (o.action ? 6500 : 3200) }
  // Two at the most: the one before stays only while it still offers something (Deshacer) or says what went wrong.
  toasts = [...toasts.filter((x) => x.action || x.tone === 'error').slice(-1), t]
  emit()
}
function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

function Item({ t }: { t: Toast }) {
  useEffect(() => {
    const h = window.setTimeout(() => dismiss(t.id), t.ms)
    return () => window.clearTimeout(h)
  }, [t.id, t.ms])
  const I = t.tone === 'error' ? CircleAlert : t.tone === 'info' ? Info : CircleCheck
  return (
    <div className="anim-rise pointer-events-auto flex items-center gap-3 rounded-full bg-pill py-2 pl-4 pr-2 text-on-pill shadow-none" role={t.tone === 'error' ? 'alert' : 'status'}>
      <I size={18} aria-hidden="true" className={`shrink-0 ${t.tone === 'error' ? 'text-[#e23b4a]' : ''}`} />
      <span className="min-w-0 text-sm font-medium">{t.text}</span>
      {t.action ? (
        <button
          type="button"
          className="ml-1 shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold underline-offset-2 hover:underline"
          onClick={() => {
            t.action?.run()
            dismiss(t.id)
          }}
        >
          {t.action.label}
        </button>
      ) : null}
      <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-full opacity-70 hover:opacity-100" onClick={() => dismiss(t.id)} aria-label="Cerrar aviso">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  )
}

/** With a window open, a notice must not hide its buttons: it goes beside it, above it or below it, wherever there is room, and if not, just over them. */
function useSpot(el: HTMLElement | undefined): CSSProperties | undefined {
  const [spot, setSpot] = useState<CSSProperties>()
  useLayoutEffect(() => {
    if (!el) return
    const measure = () => {
      const w = window.innerWidth
      const free = window.innerHeight - el.offsetHeight
      const side = (w - el.offsetWidth) / 2
      const foot = (el.querySelector<HTMLElement>(':scope > footer')?.offsetHeight ?? 0) + 12
      if (w < 640) setSpot({ bottom: free > 150 ? el.offsetHeight + 12 : foot })
      else if (side >= 340) setSpot({ left: side + el.offsetWidth + 12, paddingLeft: 0, alignItems: 'flex-end' })
      else setSpot({ bottom: free > 260 ? 24 : free / 2 + foot })
    }
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      seen.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [el])
  return el ? spot : undefined
}

export function Toaster() {
  const list = useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => toasts,
  )
  // Nothing outside an open window can be seen or tapped: the notices go inside the top one.
  const top = useTopLayer()
  const spot = useSpot(list.length ? top?.el : undefined)
  const box = (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6 xl:items-end xl:px-6" style={spot} aria-live="polite">
      {list.map((t) => (
        <Item key={t.id} t={t} />
      ))}
    </div>
  )
  return top ? createPortal(box, top.el) : box
}
