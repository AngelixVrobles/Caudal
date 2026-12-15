import { useEffect, useState } from 'react'
import { Download, Loader2, Mic, ShieldCheck } from 'lucide-react'
import { Sheet } from '../ui/Sheet'
import { closeDictationSetup, dictateNow, installPrivate, refreshLocal, setCloudDictation, useDictSetup, type DictSetup } from './voice'

/** "el dictado de Google", or a plain name when the browser's service is unknown. */
export const onlineName = (s: DictSetup) => (s.vendor ? `el dictado de ${s.vendor}` : 'el dictado en línea')
const who = (s: DictSetup) => s.vendor ?? 'un servicio en línea'
const touch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

/** Where private dictation does work, for a browser that can't. */
function elsewhere(s: DictSetup): string {
  const phone = touch()
  if (s.vendor === 'Google' && !phone) return 'Actualiza Chrome para dictar en privado.'
  return `El dictado privado funciona en Chrome para computadora.${phone ? ' También puedes usar el micrófono del teclado del teléfono; ahí tu teclado decide dónde se procesa la voz.' : ''}`
}

/** On-device dictation: what this browser can do, and its one-time download. Shared by the setup sheet and Ajustes. */
export function PrivateStatus({ s }: { s: DictSetup }) {
  const [failed, setFailed] = useState(false)
  const busy = s.installing || s.local === 'downloading'
  // While the browser downloads the language, ask it again every few seconds.
  useEffect(() => {
    if (s.local !== 'downloading' || s.installing) return
    const h = window.setInterval(() => void refreshLocal(), 3000)
    return () => window.clearInterval(h)
  }, [s.local, s.installing])

  const download = () => {
    setFailed(false)
    void installPrivate().then((r) => setFailed(r === 'failed'))
  }

  if (s.local === 'checking' || s.local === 'unknown')
    return (
      <p role="status" className="flex items-center gap-2 text-[15px] text-mute">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Comprobando qué puede hacer este navegador…
      </p>
    )
  if (s.local === 'available')
    return (
      <div role="status" className="flex flex-col items-start gap-2">
        <span className="badge badge-pos">
          <ShieldCheck size={12} aria-hidden="true" /> Dictado privado listo
        </span>
        <p className="text-[15px]">Tu voz se convierte en texto en este dispositivo y no sale de aquí.</p>
      </div>
    )
  if (s.local === 'downloadable' || busy)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-[15px]">
          Para que tu voz no salga de este dispositivo, el navegador necesita el reconocimiento de voz en español. Se descarga una sola vez: unos 60 MB.
        </p>
        <div role="status" className="w-full">
          {busy ? (
            <p className="flex items-center gap-2 text-[15px] text-mute">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Descargando… Puedes seguir usando Caudal mientras tanto.
            </p>
          ) : null}
        </div>
        {!busy ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={download}>
            <Download size={16} aria-hidden="true" /> Descargar el dictado privado
          </button>
        ) : null}
        {failed ? (
          <p role="alert" className="text-[13px] text-neg">
            No se pudo descargar. Revisa tu conexión e inténtalo de nuevo.
          </p>
        ) : null}
      </div>
    )
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[15px]">Este navegador no puede convertir tu voz en texto dentro del dispositivo.</p>
      <p className="text-[13px] text-mute">{elsewhere(s)}</p>
    </div>
  )
}

function SetupSheet({ s }: { s: DictSetup }) {
  const allowCloud = () => {
    setCloudDictation(true)
    dictateNow()
  }
  const ready = s.local === 'available'
  const canDownload = s.local === 'downloadable' || s.local === 'downloading' || s.installing
  return (
    <Sheet open onClose={closeDictationSetup} title="Dictado privado" subtitle="Antes de usar el micrófono, elige dónde se convierte tu voz en texto.">
      <div className="flex flex-col gap-5 pb-2">
        <PrivateStatus s={s} />
        {ready ? (
          <button type="button" className="btn btn-primary self-start" onClick={dictateNow}>
            <Mic size={18} aria-hidden="true" /> Dictar ahora
          </button>
        ) : s.local === 'checking' || s.local === 'unknown' ? null : canDownload ? (
          <div className="border-t border-divider pt-4">
            <p className="text-[14px] text-mute">
              ¿Prefieres no descargar nada? Con {onlineName(s)}, lo que dices se envía a {who(s)} para convertirlo en texto.
            </p>
            <button type="button" className="btn btn-ghost btn-sm mt-2 -ml-3" onClick={allowCloud}>
              Usar {onlineName(s)}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-[15px]">Puedes usar {onlineName(s)}: lo que dices se envía a {who(s)} para convertirlo en texto.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary btn-sm" onClick={allowCloud}>
                <Mic size={16} aria-hidden="true" /> Usar {onlineName(s)}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeDictationSetup}>
                Ahora no
              </button>
            </div>
          </div>
        )}
        <p className="text-[13px] text-mute">Puedes cambiarlo cuando quieras en Ajustes → Dictado. Esta elección es solo para este dispositivo.</p>
      </div>
    </Sheet>
  )
}

/** The web app asks once, the first time someone taps a microphone, where their voice may go. */
export function DictationSetup() {
  const s = useDictSetup()
  return s.open ? <SetupSheet s={s} /> : null
}
