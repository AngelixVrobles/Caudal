import { useEffect, useId, useRef, useState } from 'react'
import { Camera, ClipboardPaste, Keyboard, Loader2, Mic, MicOff, Sparkles, Square, TriangleAlert } from 'lucide-react'
import type { AppData, Tx } from '../data/types'
import { useData } from '../data/store'
import { closeSheets, goTo, openSheet, useDerived } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { Segmented } from '../ui/Field'
import { Tile } from '../ui/bits'
import { isDup } from '../engine/dupes'
import { effects, isReady } from '../engine/entries'
import { isOpen } from '../engine/owed'
import { parseMany, type Parsed } from '../engine/parse'
import { aiError, readBankText, readReceipt, useAI, type Draft } from './ai'
import { DraftCard, type CapDraft } from './DraftCard'
import { saveEntries } from './quickSave'
import { dictationNote, useDictSetup, useDictation } from './voice'
import type { Ends } from './forms'

type Mode = 'text' | 'voice' | 'photo' | 'paste'

/** The web app without a key yet: what the photo and the bank text need, and where to set it. */
function KeyNeeded({ what }: { what: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[20px] border border-dashed border-line px-4 py-6 text-center">
      <Sparkles size={28} className="text-brand" aria-hidden="true" />
      <p className="font-semibold">Conecta Claude para {what}</p>
      <p className="max-w-[44ch] text-[13px] text-mute">Usa tu propia clave de Anthropic: la conectas una vez en Ajustes y cada lectura cuesta unos centavos de dólar.</p>
      <button
        type="button"
        className="btn btn-primary btn-sm mt-2"
        onClick={() => {
          closeSheets()
          goTo('ajustes', 's-ia')
        }}
      >
        Conectar mi clave
      </button>
    </div>
  )
}

/** What to try first: what you have decides which ones are shown. */
function examples(data: AppData): string[] {
  const card = data.accounts.some((a) => !a.archived && a.type === 'credit')
  // "vendí 20 pollos a 350", with what you sell when its name can be counted.
  const goods = data.businesses.map((b) => b.name.trim().toLowerCase()).find((n) => /^\p{L}{3,}s$/u.test(n)) ?? 'pollos'
  // One who still owes, so that trying it says something.
  const client = (data.clients.find((c) => c.active && data.receivables.some((r) => r.clientId === c.id && isOpen(r))) ?? data.clients.find((c) => c.active))?.name
  return ['350 colmado ayer', '2000 gasolina y 150 café', data.businesses.length ? `vendí 20 ${goods} a 350` : '+45000 nómina', ...(card ? ['pagué la tarjeta 5000', 'nevera 27600 en 12 cuotas'] : ['5000 de débito a ahorro']), 'Juan me debe 3000', ...(client ? [`${client} me pagó`] : [])]
}

/** A debt you already have is shown, but not saved again unless you mark it. */
const fromParsed = (p: Parsed, i: number): CapDraft => ({ ...p, key: `p${i}`, payer: p.from, include: !p.owed?.again, dup: false })

function fromAI(d: Draft, data: AppData, fallbackAccount: string | undefined): CapDraft {
  const dup = isDup(data, d)
  return { key: d.id, date: d.date, amount: d.amount || null, type: d.type, payee: d.payee, categoryId: d.categoryId, accountId: d.accountId ?? fallbackAccount, tags: [], include: !dup, dup, items: d.items }
}

/** What a draft said before any edit: the same line again is the same movement. */
const says = (d: CapDraft) => `${d.key}|${d.date}|${d.type}|${d.amount}|${d.payee}|${d.owed?.person ?? ''}`

/** Phone photos are large: send at most 1600 px on the long side, as JPEG. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale)
    c.height = Math.round(bmp.height * scale)
    const g = c.getContext('2d')
    if (!g) return file
    g.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const out = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.86))
    return out ?? file
  } catch {
    return file
  }
}

export function CaptureSheet({ mode: initial = 'text', text: initialText = '', onClose, onDone }: { mode?: Mode; text?: string } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const ai = useAI()
  const fid = useId()
  const [mode, setMode] = useState<Mode>(initial)
  const [text, setText] = useState(initialText)
  const [edits, setEdits] = useState<Record<string, Partial<CapDraft>>>({})
  const [aiDrafts, setAiDrafts] = useState<CapDraft[]>([])
  /** What a draft said → the movement or the debt it became in the full form. */
  const [savedAs, setSavedAs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [paste, setPaste] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const voice = useDictation((t) => {
    setText((prev) => `${prev} ${t}`.trim())
    setEdits({})
    setMode('voice')
  })
  const voiceNote = dictationNote(useDictSetup())

  useEffect(() => () => abort.current?.abort(), [])
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo)
    },
    [photo],
  )

  const live = data.accounts.filter((a) => !a.archived)
  const fallbackAccount = live.find((a) => a.liquid)?.id ?? live[0]?.id
  const parsed = mode === 'text' || mode === 'voice' ? parseMany(text, data, today) : []
  const base: CapDraft[] = mode === 'text' || mode === 'voice' ? parsed.map(fromParsed) : aiDrafts
  const isSaved = (d: CapDraft) => {
    const id = savedAs[says(d)]
    return !!id && (data.txs.some((t) => t.id === id) || data.receivables.some((r) => r.id === id))
  }
  const drafts = base.map((d) => ({ ...d, ...edits[d.key], saved: isSaved(d) }))
  const ready = drafts.filter((d) => !d.saved && d.include && isReady(data, ctx.s, d))
  const after = effects(
    data,
    ctx.s,
    today,
    drafts.map((d) => (d.saved ? { ...d, include: false } : d)),
  )
  const aiOff = ai.state === 'off'
  // The web app shows what the photo and the bank text can do, even before a key is connected.
  const keyNeeded = ai.needsKey && !ai.byUser

  const edit = (key: string, p: Partial<CapDraft>) => setEdits((e) => ({ ...e, [key]: { ...e[key], ...p } }))

  const run = async (fn: (signal: AbortSignal) => Promise<CapDraft[]>) => {
    abort.current?.abort()
    const ac = new AbortController()
    abort.current = ac
    setBusy(true)
    setError('')
    try {
      const out = await fn(ac.signal)
      if (ac.signal.aborted) return
      setEdits({})
      setAiDrafts(out)
      if (!out.length) setError('No encontramos movimientos en eso. Prueba con otra foto o con más texto.')
    } catch (e) {
      if (!ac.signal.aborted) setError(aiError(e))
    } finally {
      if (abort.current === ac) {
        abort.current = null
        setBusy(false)
      }
    }
  }

  const onPhoto = (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Elige una imagen (JPG, PNG o HEIC).')
      return
    }
    setPhoto(URL.createObjectURL(file))
    void run(async (signal) => {
      const img = await shrink(file)
      const d = await readReceipt(img, data, ctx.s, today, signal)
      if (!d.amount && !d.payee) return []
      return [fromAI(d, data, fallbackAccount)]
    })
  }

  const readPaste = () => {
    if (!paste.trim()) return
    void run(async (signal) => (await readBankText(paste, data, ctx.s, today, signal)).map((d) => fromAI(d, data, fallbackAccount)))
  }

  const sourceFor: Record<Mode, Tx['source']> = { text: 'quick', voice: 'voice', photo: 'receipt', paste: 'paste' }
  const save = () => {
    if (!ready.length) return
    const named = ready.map((d) => (d.owed || d.type === 'transfer' || d.payee.trim() ? d : { ...d, payee: ctx.cat.get(d.categoryId ?? '')?.name ?? '' }))
    saveEntries(data, ctx.s, today, named, sourceFor[mode])
    onDone()
  }

  const openFull = (d: CapDraft) => {
    const { date, type, payee, categoryId, accountId, toAccountId, toAmount, months, tags, owed } = d
    const note = [d.how, d.note].filter(Boolean).join(' · ') || undefined
    const amount = d.amount ?? undefined
    const said = base.find((b) => b.key === d.key)
    const others = drafts.some((x) => x.key !== d.key && x.include && !x.saved)
    // Saved from the full form: with nothing else waiting here, this window is done too.
    const saved = (id?: string) => {
      if (id && said && others) setSavedAs((m) => ({ ...m, [says(said)]: id }))
      else if (id) onDone(id)
    }
    if (owed) openSheet({ kind: 'owed', takeOut: owed.out, draft: { kind: owed.kind, person: owed.person, due: owed.due, concept: payee, amount, date, categoryId, accountId, note } }, saved)
    else openSheet({ kind: 'tx', draft: { date, type, payee, categoryId, accountId, toAccountId, toAmount, months, note, tags, amount, source: sourceFor[mode] } }, saved)
  }

  const modes: { value: Mode; label: string }[] = [{ value: 'text', label: 'Escribir' }]
  if (voice.available) modes.push({ value: 'voice', label: 'Dictar' })
  if (!aiOff || keyNeeded) modes.push({ value: 'photo', label: 'Foto' }, { value: 'paste', label: 'Pegar' })

  if (!live.length) {
    return (
      <Sheet open onClose={onClose} title="Agregar movimiento">
        <div className="flex flex-col items-center py-8 text-center">
          <Tile icon="Wallet" color="blue" size={56} />
          <h3 className="mt-4 text-lg">Primero crea una cuenta</h3>
          <p className="mt-1 max-w-[40ch] text-sm text-mute">Cada movimiento sale de una cuenta o entra a ella: efectivo, débito o tarjeta.</p>
          <button type="button" className="btn btn-primary mt-5" onClick={() => openSheet({ kind: 'account' }, () => requestAnimationFrame(() => inputRef.current?.focus()))}>
            Crear cuenta
          </button>
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title="Agregar"
      subtitle={mode === 'photo' ? 'Tómale una foto a la factura y la IA llena todo.' : mode === 'paste' ? 'Pega notificaciones, SMS o tu estado de cuenta.' : 'Escribe como hablas. Caudal entiende montos, fechas, cuentas y quién te debe.'}
      footer={
        <div className="flex items-center gap-3">
          <span className="text-sm text-mute" aria-live="polite">
            {drafts.length ? `${ready.length} de ${drafts.filter((d) => !d.saved).length} listos` : ''}
          </span>
          <button type="button" className="btn btn-primary ml-auto min-w-[140px]" disabled={!ready.length} onClick={save}>
            {ready.length > 1 ? `Guardar ${ready.length}` : 'Guardar'}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {modes.length > 1 ? (
          <Segmented<Mode>
            label="Forma de capturar"
            value={mode === 'voice' && !voice.available ? 'text' : mode}
            onChange={(m) => {
              setMode(m)
              setError('')
              if (m === 'text') requestAnimationFrame(() => inputRef.current?.focus())
            }}
            options={modes}
          />
        ) : null}

        {mode === 'voice' && voice.available ? (
          <div className="flex flex-col items-center gap-2 py-1">
            <button
              type="button"
              className={`grid h-20 w-20 place-items-center rounded-full text-white transition-transform active:scale-95 ${voice.listening ? 'listening bg-neg' : 'bg-brand'}`}
              aria-label={voice.listening ? 'Terminar dictado' : 'Empezar a dictar'}
              aria-pressed={voice.listening}
              onClick={() => (voice.listening ? voice.stop() : voice.start())}
            >
              {voice.listening ? <Square size={26} fill="currentColor" aria-hidden="true" /> : <Mic size={32} aria-hidden="true" />}
            </button>
            <span className="text-sm text-mute">{voice.listening ? 'Toca para terminar' : 'Toca y di tu gasto, como a un amigo'}</span>
            {voiceNote ? <span className="text-center text-[13px] text-mute">{voiceNote}</span> : null}
          </div>
        ) : null}

        {mode === 'text' || mode === 'voice' ? (
          <div>
            <label htmlFor={`${fid}-q`} className="sr-only">
              Describe el movimiento
            </label>
            <div className="input flex items-center gap-2 py-1 pr-1.5">
              <Keyboard size={18} className="shrink-0 text-faint" aria-hidden="true" />
              <input
                ref={inputRef}
                id={`${fid}-q`}
                className="min-w-0 flex-1 bg-transparent text-[17px] outline-none"
                placeholder="Ej. 350 colmado ayer con efectivo…"
                value={text}
                autoFocus={mode === 'text'}
                data-autofocus={mode === 'text' ? 'always' : undefined}
                autoComplete="off"
                enterKeyHint="done"
                onChange={(e) => {
                  setText(e.target.value)
                  setEdits({})
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    save()
                  }
                }}
              />
              {voice.available && mode === 'text' ? (
                <button
                  type="button"
                  className={`icon-btn shrink-0 ${voice.listening ? 'listening bg-neg text-white hover:bg-neg' : ''}`}
                  aria-label={voice.listening ? 'Detener dictado' : 'Dictar'}
                  aria-pressed={voice.listening}
                  onClick={() => (voice.listening ? voice.stop() : voice.start())}
                >
                  {voice.listening ? <Square size={16} fill="currentColor" aria-hidden="true" /> : <Mic size={19} aria-hidden="true" />}
                </button>
              ) : null}
            </div>
            {voice.listening ? (
              <p className="mt-2 text-sm text-mute" aria-live="polite">
                {voice.partial ? `«${voice.partial}»` : 'Te escucho… di algo como «doscientos de súper con débito».'}
              </p>
            ) : null}
            {voice.error ? (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-warn" role="alert">
                <MicOff size={15} aria-hidden="true" /> {voice.error}
              </p>
            ) : null}
            {!text ? (
              <div className="mt-3 flex flex-wrap gap-2" aria-label="Ejemplos">
                {examples(data).map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    className="chip text-mute"
                    onClick={() => {
                      setText(ex)
                      setEdits({})
                      inputRef.current?.focus()
                    }}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {mode === 'photo' && keyNeeded ? <KeyNeeded what="leer tus facturas" /> : null}
        {mode === 'paste' && keyNeeded ? <KeyNeeded what="leer el texto de tu banco" /> : null}

        {mode === 'photo' && !keyNeeded ? (
          <div className="flex flex-col gap-3">
            <label className={`flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border border-dashed border-line p-4 text-center transition-colors hover:bg-raised ${busy ? 'pointer-events-none opacity-60' : ''}`}>
              {photo ? <img src={photo} alt="Foto de la factura" className="max-h-[220px] rounded-[12px] object-contain" /> : <Camera size={30} className="text-mute" aria-hidden="true" />}
              <span className="font-semibold">{photo ? 'Usar otra foto' : 'Tomar o elegir foto de la factura'}</span>
              <span className="text-[13px] text-mute">Factura, recibo o comprobante de transferencia</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  onPhoto(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            {!ai.images && ai.state === 'ready' ? <p className="text-sm text-warn">Esta vista no puede enviar fotos a la IA. Usa Escribir o Pegar.</p> : null}
          </div>
        ) : null}

        {mode === 'paste' && !keyNeeded ? (
          <div className="flex flex-col gap-3">
            <label htmlFor={`${fid}-paste`} className="sr-only">
              Texto de tu banco
            </label>
            <textarea
              id={`${fid}-paste`}
              className="input min-h-[140px] py-3 text-[15px]"
              placeholder={'Ej.\nCompra aprobada por RD$1,250.00 en LA SIRENA con tu tarjeta *4321 el 10/12\nRetiro en cajero RD$2,000.00 11/12'}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              maxLength={20000}
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-brand" disabled={!paste.trim() || busy} onClick={readPaste}>
                <Sparkles size={17} aria-hidden="true" /> Leer movimientos
              </button>
              {'clipboard' in navigator && typeof navigator.clipboard?.readText === 'function' ? (
                <button
                  type="button"
                  className="btn btn-soft"
                  onClick={() => {
                    navigator.clipboard.readText().then(
                      (t) => setPaste(t.slice(0, 20000)),
                      () => setError('No pudimos leer el portapapeles. Pega con Ctrl+V o mantén presionado.'),
                    )
                  }}
                >
                  <ClipboardPaste size={17} aria-hidden="true" /> Pegar
                </button>
              ) : null}
            </div>
            <p className="hint">Se envía a la IA solo el texto que pegues aquí. Nunca compartas contraseñas ni números completos de tarjeta.</p>
          </div>
        ) : null}

        {busy ? (
          <div className="flex items-center gap-3 rounded-[12px] bg-raised p-3 text-sm" role="status">
            <Loader2 size={18} className="animate-spin" aria-hidden="true" />
            <span className="flex-1">{mode === 'photo' ? 'Leyendo la factura…' : 'Leyendo tus movimientos…'}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => abort.current?.abort()}>
              Cancelar
            </button>
          </div>
        ) : null}
        {error ? (
          <p className="flex items-start gap-2 rounded-[12px] bg-raised p-3 text-sm" role="alert">
            <TriangleAlert size={17} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" /> {error}
          </p>
        ) : null}

        {drafts.length ? (
          <ul className="flex flex-col gap-2" aria-label="Vista previa">
            {drafts.map((d, i) => (
              <DraftCard key={d.key} d={d} data={data} s={ctx.s} today={today} multi={drafts.length > 1} effect={after[i]} onEdit={(p) => edit(d.key, p)} onOpen={() => openFull(d)} />
            ))}
          </ul>
        ) : null}
      </div>
    </Sheet>
  )
}
