import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface Props {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  headerExtra?: ReactNode
}

/** A modal sheet: native <dialog> (focus trap, Esc), bottom sheet on phones, panel on desktop. */
/** Back to the control that opened a sheet, unless something else has taken the focus since (a field, another sheet). */
function restoreFocus(el: HTMLElement | null) {
  const now = document.activeElement
  if (el?.isConnected && el !== document.body && (!now || now === document.body || !now.isConnected)) el.focus({ preventScroll: true })
}

export function Sheet({ open, onClose, title, subtitle, children, footer, wide, headerExtra }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      try {
        d.showModal()
      } catch {
        d.setAttribute('open', '')
      }
      // showModal() moves focus to the first button (the close X); a field marked data-autofocus takes it back.
      // On touch screens only fields made for typing right away ("always") do: elsewhere the keyboard would cover the sheet.
      const f = d.querySelector<HTMLElement>('[data-autofocus]')
      if (f && (f.dataset.autofocus === 'always' || window.matchMedia('(pointer: fine)').matches)) f.focus()
    } else if (!open && d.open) {
      d.close()
      restoreFocus(returnTo.current)
    }
  }, [open])
  useEffect(() => {
    const d = ref.current
    const back = returnTo
    return () => {
      if (d?.open) d.close()
      restoreFocus(back.current)
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={`sheet ${wide ? 'sheet-wide' : ''}`}
      aria-labelledby={`${id}-t`}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open && (
        <>
          <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden="true" />
          <header className="flex items-start gap-3 px-5 pt-3 pb-4 sm:px-6 sm:pt-6">
            <div className="flex-1">
              <h2 id={`${id}-t`} className="text-[22px] leading-tight">
                {title}
              </h2>
              {subtitle ? <p className="mt-1 text-sm text-mute">{subtitle}</p> : null}
            </div>
            {headerExtra}
            <button type="button" className="icon-btn -mr-2 -mt-1" onClick={onClose} aria-label="Cerrar">
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          <div className="sheet-body flex-1">{children}</div>
          {footer ? <footer className="border-t border-divider px-5 py-3 sm:px-6 pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</footer> : null}
        </>
      )}
    </dialog>
  )
}
