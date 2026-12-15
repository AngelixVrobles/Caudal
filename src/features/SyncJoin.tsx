import { useId, useState, type FormEvent } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { joinSync, normalizeCode } from './sync'
import { syncErrorText } from './syncText'
import { toast } from '../ui/toast'

/**
 * Joins this device to the copy another device started, with its code.
 * askKeep: this device already has data of its own, so the person chooses to merge it or let it go.
 */
export function SyncJoinForm({ askKeep, onJoined }: { askKeep: boolean; onJoined?: () => void }) {
  const fid = useId()
  const [code, setCode] = useState('')
  const [keep, setKeep] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!normalizeCode(code)) return setError(syncErrorText('bad_code'))
    setBusy(true)
    setError('')
    const r = await joinSync(code, askKeep && keep)
    setBusy(false)
    if (!r.ok) return setError(syncErrorText(r.error))
    setCode('')
    toast('Listo: este dispositivo quedó sincronizado.', { tone: 'ok' })
    onJoined?.()
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-3">
      <div>
        <label htmlFor={`${fid}-code`} className="font-medium">
          Código de sincronización
        </label>
        <input
          id={`${fid}-code`}
          name="sync-code"
          className="input mt-1.5 w-full font-mono text-[16px] uppercase tracking-wider"
          placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={40}
          value={code}
          onChange={(e) => {
            setCode(e.target.value)
            if (error) setError('')
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fid}-err` : `${fid}-hint`}
          data-autofocus
        />
        {error ? (
          <p id={`${fid}-err`} role="alert" className="mt-1.5 text-[13px] text-neg">
            {error}
          </p>
        ) : (
          <p id={`${fid}-hint`} className="mt-1.5 text-[13px] text-mute">
            Lo ves en tu otro dispositivo, en Ajustes → Sincronizar dispositivos.
          </p>
        )}
      </div>
      {askKeep ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-[14px] font-medium">Los datos que ya tienes aquí</legend>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[14px]">
            <input type="radio" name={`${fid}-keep`} checked={keep} onChange={() => setKeep(true)} className="size-[18px] accent-brand" />
            Unirlos con los sincronizados
          </label>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[14px]">
            <input type="radio" name={`${fid}-keep`} checked={!keep} onChange={() => setKeep(false)} className="size-[18px] accent-brand" />
            Borrarlos y usar solo los sincronizados
          </label>
        </fieldset>
      ) : null}
      <div>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
          {busy ? 'Uniendo…' : askKeep && !keep ? 'Borrar los de aquí y unir' : 'Unir este dispositivo'}
        </button>
      </div>
    </form>
  )
}
