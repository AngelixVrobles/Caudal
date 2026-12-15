import { useEffect, useState } from 'react'
import { Delete, LockKeyhole } from 'lucide-react'
import { Sheet } from '../ui/Sheet'
import { toast } from '../ui/toast'
import { checkPin, pinLength, setPin, unlock, waitSeconds } from './pin'
import { Logo } from '../ui/Logo'
import { WEB } from '../app/target'

function Dots({ n, filled, error }: { n: number; filled: number; error?: boolean }) {
  return (
    <div className={`flex justify-center gap-3.5 ${error ? 'animate-[shake_320ms_ease]' : ''}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={`h-3.5 w-3.5 rounded-full transition-colors ${i < filled ? 'bg-ink' : 'bg-raised'}`} />
      ))}
    </div>
  )
}

function Keypad({ onKey, onDelete, disabled }: { onKey: (d: string) => void; onDelete: () => void; disabled?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del']
  return (
    <div className="mx-auto grid w-full max-w-[300px] grid-cols-3 gap-3">
      {keys.map((k, i) =>
        k === '' ? (
          <span key={i} />
        ) : k === 'del' ? (
          <button key={i} type="button" className="grid h-[68px] place-items-center rounded-full text-mute hover:bg-raised" onClick={onDelete} aria-label="Borrar" disabled={disabled}>
            <Delete size={24} aria-hidden="true" />
          </button>
        ) : (
          <button key={i} type="button" className="display grid h-[68px] place-items-center rounded-full bg-surface text-[28px] hover:bg-raised active:scale-95 transition-transform" onClick={() => onKey(k)} disabled={disabled}>
            {k}
          </button>
        ),
      )}
    </div>
  )
}

/** Full-screen lock shown before any data when a PIN is set on this device. */
export function PinLock() {
  const len = pinLength()
  const [pin, setPinText] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useState(waitSeconds)
  const [forgot, setForgot] = useState(false)

  useEffect(() => {
    if (!wait) return
    const t = window.setInterval(() => setWait(waitSeconds()), 1000)
    return () => window.clearInterval(t)
  }, [wait])

  const tryPin = async (p: string) => {
    setBusy(true)
    const ok = await checkPin(p)
    setBusy(false)
    if (ok) {
      unlock()
      return
    }
    setPinText('')
    setErr('PIN incorrecto')
    setWait(waitSeconds())
  }
  const add = (d: string) => {
    if (busy || wait) return
    setErr('')
    const p = (pin + d).slice(0, len)
    setPinText(p)
    if (p.length === len) void tryPin(p)
  }
  const del = () => setPinText(pin.slice(0, -1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) add(e.key)
      else if (e.key === 'Backspace') del()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-8 bg-canvas px-6 pt-[env(safe-area-inset-top)] pb-[max(24px,env(safe-area-inset-bottom))]" role="dialog" aria-modal="true" aria-labelledby="pin-title">
      <div className="flex flex-col items-center gap-3 text-center">
        <Logo size={44} />
        <h1 id="pin-title" className="display text-[26px]">
          Escribe tu PIN
        </h1>
        <p className="min-h-[20px] text-sm text-mute" role="status" aria-live="polite">
          {wait ? `Demasiados intentos. Espera ${wait} s.` : err || (busy ? 'Verificando…' : `${pin.length} de ${len} dígitos`)}
        </p>
      </div>
      <Dots n={len} filled={pin.length} error={!!err} />
      <Keypad onKey={add} onDelete={del} disabled={busy || wait > 0} />
      <button type="button" className="link text-sm" onClick={() => setForgot(!forgot)} aria-expanded={forgot}>
        ¿Olvidaste tu PIN?
      </button>
      {forgot ? (
        <p className="max-w-[44ch] text-center text-sm text-mute">
          {WEB
            ? 'Por seguridad no se puede recuperar. Para quitarlo, borra los datos de este sitio en la configuración de tu navegador. Eso también borra tus movimientos: después podrás restaurar tu último respaldo.'
            : 'Por seguridad no se puede recuperar. Para quitarlo, borra los datos de este sitio en la configuración de tu navegador. Lo que guardaste en Claude no se pierde; lo guardado solo en este navegador, sí.'}
        </p>
      ) : null}
    </div>
  )
}

/** Set or change the PIN: type it twice. */
export function PinSetupSheet({ onClose }: { onClose: () => void }) {
  const [len, setLen] = useState<4 | 6>(4)
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [err, setErr] = useState('')
  const stage = first.length < len ? 1 : 2
  const value = stage === 1 ? first : second

  const add = (d: string) => {
    setErr('')
    if (stage === 1) setFirst((first + d).slice(0, len))
    else {
      const s2 = (second + d).slice(0, len)
      setSecond(s2)
      if (s2.length === len) {
        if (s2 !== first) {
          setErr('No coinciden. Empieza de nuevo.')
          setFirst('')
          setSecond('')
          return
        }
        void setPin(s2).then(
          () => {
            toast('PIN activado en este dispositivo')
            onClose()
          },
          () => setErr('No se pudo guardar el PIN en este navegador.'),
        )
      }
    }
  }
  const del = () => (stage === 1 ? setFirst(first.slice(0, -1)) : setSecond(second.slice(0, -1)))

  return (
    <Sheet open onClose={onClose} title="Bloqueo con PIN" subtitle="Protege la vista en este dispositivo. No cifra tus datos.">
      <div className="flex flex-col items-center gap-6 pb-2">
        <div className="seg" role="group" aria-label="Largo del PIN">
          <button type="button" aria-pressed={len === 4} onClick={() => (setLen(4), setFirst(''), setSecond(''))}>
            4 dígitos
          </button>
          <button type="button" aria-pressed={len === 6} onClick={() => (setLen(6), setFirst(''), setSecond(''))}>
            6 dígitos
          </button>
        </div>
        <div className="flex items-center gap-2 font-semibold">
          <LockKeyhole size={18} aria-hidden="true" />
          {stage === 1 ? 'Elige un PIN' : 'Repítelo para confirmar'}
        </div>
        <Dots n={len} filled={value.length} error={!!err} />
        <p className="min-h-[20px] text-sm text-neg" role="alert">
          {err}
        </p>
        <Keypad onKey={add} onDelete={del} />
      </div>
    </Sheet>
  )
}
