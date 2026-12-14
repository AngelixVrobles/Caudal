import { useId, useState } from 'react'
import { Sheet } from './Sheet'
import { Field } from './Field'

export interface ConfirmReq {
  title: string
  body: string
  label: string
  danger?: boolean
  typeWord?: string
  run: () => void
}

/** A yes/no sheet; with typeWord the person must type it to enable the action. */
export function Confirm({ req, onClose }: { req: ConfirmReq; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const fid = useId()
  const ok = !req.typeWord || typed.trim().toUpperCase() === req.typeWord
  return (
    <Sheet
      open
      onClose={onClose}
      title={req.title}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={`btn ${req.danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={!ok}
            onClick={() => {
              onClose()
              req.run()
            }}
          >
            {req.label}
          </button>
        </div>
      }
    >
      <p className="text-[15px] leading-relaxed">{req.body}</p>
      {req.typeWord ? (
        <div className="mt-4">
          <Field label={`Escribe ${req.typeWord} para confirmar`} htmlFor={`${fid}-w`}>
            <input id={`${fid}-w`} className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          </Field>
        </div>
      ) : null}
    </Sheet>
  )
}
