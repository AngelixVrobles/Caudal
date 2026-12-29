import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { closeLayer, openLayer, titleLayer, topLayer } from '../app/layers'

interface Props {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  headerExtra?: ReactNode
  /** A form: once something is typed, a tap outside, Esc or Back asks before losing it. The X does not. */
  guard?: boolean
}

/** Back to the control that opened a sheet, unless something else has taken the focus since (a field, another sheet). */
function restoreFocus(el: HTMLElement | null) {
  const now = document.activeElement
  if (el?.isConnected && el !== document.body && (!now || now === document.body || !now.isConnected)) el.focus({ preventScroll: true })
}

/** A modal sheet: native <dialog> (focus trap, Esc), bottom sheet on phones, panel on desktop. */
export function Sheet({ open, onClose, title, subtitle, children, footer, wide, headerExtra, guard }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const typed = useRef(false)
  const id = useId()
  // The window this one was opened from: it waits underneath, and closing this one goes back to it.
  const [from, setFrom] = useState(() => topLayer()?.title)
  const [asking, setAsking] = useState(false)

  // A second try closes it: asked once is enough.
  const leave = () => {
    if (guard && typed.current && !asking) setAsking(true)
    else onClose()
  }
  const acts = useRef({ leave, onClose, title })
  useLayoutEffect(() => {
    acts.current = { leave, onClose, title }
  })

  useLayoutEffect(() => {
    const d = ref.current
    if (!d || !open) return
    // One that closed as this one opened is not waiting underneath: there is nothing to go back to.
    setFrom(topLayer()?.title)
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!d.open) {
      try {
        d.showModal()
      } catch {
        d.setAttribute('open', '')
      }
    }
    // showModal() focuses the first button, the X: Enter would close what was just opened, and Safari draws a ring on it.
    // A field marked data-autofocus takes the focus instead; without one, the window itself.
    // On touch screens only fields made for typing right away ("always") do: elsewhere the keyboard would cover the sheet.
    const f = d.querySelector<HTMLElement>('[data-autofocus]')
    if (f && (f.dataset.autofocus === 'always' || window.matchMedia('(pointer: fine)').matches)) f.focus()
    else d.focus({ preventScroll: true })
    openLayer({ id, title: acts.current.title, el: d, leave: () => acts.current.leave() })
    return () => {
      closeLayer(id)
      if (d.open) d.close()
      restoreFocus(opener)
    }
  }, [open, id])
  useEffect(() => titleLayer(id, title), [id, title])

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`sheet ${wide ? 'sheet-wide' : ''} ${from ? 'sheet-over' : ''}`}
      aria-labelledby={`${id}-t`}
      onInput={() => {
        typed.current = true
        if (asking) setAsking(false)
      }}
      // Enter in a field presses the window's main button, as in any form. Fields with an Enter of their own keep it.
      // On a phone that key puts the keyboard away instead: the rest of the window was behind it.
      onKeyDown={(e) => {
        const t = e.target
        if (e.key !== 'Enter' || e.defaultPrevented || e.nativeEvent.isComposing || !(t instanceof HTMLInputElement) || t.type === 'checkbox' || t.type === 'radio') return
        if (t.closest('dialog') !== e.currentTarget) return
        if (window.matchMedia('(pointer: coarse)').matches) {
          e.preventDefault()
          t.blur()
          return
        }
        const main = t.form ? null : e.currentTarget.querySelector<HTMLButtonElement>(':scope > footer .btn-primary')
        if (!main || main.disabled) return
        e.preventDefault()
        main.click()
      }}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        leave()
      }}
      // The browser may close it on its own (a second Esc or Back in a row): then it is closed for the app too.
      onClose={(e) => {
        if (e.target === e.currentTarget && !e.currentTarget.open) onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) leave()
      }}
    >
      {open && (
        <>
          <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line sm:hidden" aria-hidden="true" />
          <header className="flex items-start gap-3 px-5 pt-3 pb-4 sm:px-6 sm:pt-6">
            {from ? (
              <button type="button" className="icon-btn -mt-2 -mr-1 -ml-3 shrink-0" onClick={onClose} aria-label={`Volver a ${from}`}>
                <ArrowLeft size={22} aria-hidden="true" />
              </button>
            ) : null}
            <div className="min-w-0 flex-1">
              <h2 id={`${id}-t`} className="text-[22px] leading-tight">
                {title}
              </h2>
              {subtitle ? <p className="mt-1 text-sm text-mute">{subtitle}</p> : null}
            </div>
            {headerExtra}
            <button type="button" className="icon-btn -mt-2 -mr-2 shrink-0" onClick={onClose} aria-label="Cerrar">
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          <div className="sheet-body">{children}</div>
          {asking ? (
            <div className="anim-rise flex flex-wrap items-center gap-2 border-t border-divider px-5 py-3 sm:px-6 pb-[max(12px,env(safe-area-inset-bottom))]" role="alert">
              <p className="mr-auto text-[15px] font-medium">¿Cerrar sin guardar lo que escribiste?</p>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                Descartar
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setAsking(false)}>
                Seguir aquí
              </button>
            </div>
          ) : footer ? (
            <footer className="border-t border-divider px-5 py-3 sm:px-6 pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</footer>
          ) : null}
        </>
      )}
    </dialog>
  )
}
