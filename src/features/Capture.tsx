import { useEffect, useId, useRef, useState } from 'react'
import { Camera, ClipboardPaste, Keyboard, Loader2, Mic, MicOff, Sparkles, Square, TriangleAlert } from 'lucide-react'
import type { AppData, Tx } from '../data/types'
import { store, useData } from '../data/store'
import { goTo, openSheet, useDerived } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { Segmented } from '../ui/Field'
import { Tile } from '../ui/bits'
import { toast } from '../ui/toast'
import { useMoney } from '../ui/Money'
import { diffDays, fmtRelDay, type ISODate } from '../lib/dates'
import { parseAmount, currencyDecimals } from '../lib/money'
import { uid } from '../lib/text'
import { isDup } from '../engine/dupes'
import { parseMany, type Parsed } from '../engine/parse'
import { aiError, readBankText, readReceipt, useAI, type Draft } from './ai'
import { dictationNote, useDictSetup, useDictation } from './voice'

type Mode = 'text' | 'voice' | 'photo' | 'paste'

/** The web app without a key yet: what the photo and the bank text need, and where to set it. */
function KeyNeeded({ what, onClose }: { what: string; onClose: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[20px] border border-dashed border-line px-4 py-6 text-center">
      <Sparkles size={28} className="text-brand" aria-hidden="true" />
      <p className="font-semibold">Conecta Claude para {what}</p>
      <p className="max-w-[44ch] text-[13px] text-mute">Usa tu propia clave de Anthropic: la conectas una vez en Ajustes y cada lectura cuesta unos centavos de dólar.</p>
      <button
        type="button"
        className="btn btn-primary btn-sm mt-2"
        onClick={() => {
          onClose()
          goTo('ajustes', 's-ia')
        }}
      >
        Conectar mi clave
      </button>
    </div>
  )
}

interface CapDraft {
  key: string
  date: ISODate
  amount: number | null
  type: 'expense' | 'income' | 'transfer'
  payee: string
  categoryId?: string
  accountId?: string
  toAccountId?: string
  tags: string[]
  include: boolean
  dup: boolean
  items?: { name: string; amount: number }[]
}

const EXAMPLES = ['350 colmado ayer', '+45000 nómina', '3500 súper con tarjeta', '5000 de débito a ahorro', '2000 gasolina y 150 café']

function fromParsed(p: Parsed, i: number): CapDraft {
  return { key: `p${i}`, date: p.date, amount: p.amount, type: p.type, payee: p.payee, categoryId: p.categoryId, accountId: p.accountId, toAccountId: p.toAccountId, tags: p.tags, include: true, dup: false }
}

function fromAI(d: Draft, data: AppData, fallbackAccount: string | undefined): CapDraft {
  const dup = isDup(data, d)
  return { key: d.id, date: d.date, amount: d.amount || null, type: d.type, payee: d.payee, categoryId: d.categoryId, accountId: d.accountId ?? fallbackAccount, tags: [], include: !dup, dup, items: d.items }
}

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

export function CaptureSheet({ mode: initial = 'text', text: initialText = '', onClose }: { mode?: Mode; text?: string; onClose: () => void }) {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const ai = useAI()
  const fid = useId()
  const [mode, setMode] = useState<Mode>(initial)
  const [text, setText] = useState(initialText)
  const [edits, setEdits] = useState<Record<string, Partial<CapDraft>>>({})
  const [aiDrafts, setAiDrafts] = useState<CapDraft[]>([])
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
  const drafts = base.map((d) => ({ ...d, ...edits[d.key] }))
  const ready = drafts.filter((d) => d.include && d.amount && d.amount > 0 && d.accountId && (d.type !== 'transfer' || (d.toAccountId && d.toAccountId !== d.accountId)))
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
    const now = Date.now()
    const txs: Tx[] = ready.map((d, i) => {
      const t: Tx = {
        id: uid(),
        date: d.date,
        amount: d.amount as number,
        type: d.type,
        accountId: d.accountId as string,
        payee: d.payee.trim() || (d.type === 'transfer' ? 'Transferencia' : (ctx.cat.get(d.categoryId ?? '')?.name ?? 'Movimiento')),
        source: sourceFor[mode],
        createdAt: now + i,
      }
      if (d.type === 'transfer') t.toAccountId = d.toAccountId
      else if (d.categoryId) t.categoryId = d.categoryId
      if (d.tags.length) t.tags = d.tags
      return t
    })
    store.bulk({ txs })
    toast(txs.length === 1 ? 'Movimiento guardado' : `${txs.length} movimientos guardados`, { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: txs }) } })
    onClose()
  }

  const openFull = (d: CapDraft) => {
    const draft: Partial<Tx> = { date: d.date, type: d.type, payee: d.payee, categoryId: d.categoryId, accountId: d.accountId, toAccountId: d.toAccountId, tags: d.tags, source: sourceFor[mode] }
    if (d.amount) draft.amount = d.amount
    openSheet({ kind: 'tx', draft })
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
          <button type="button" className="btn btn-primary mt-5" onClick={() => openSheet({ kind: 'account' })}>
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
      title="Agregar"
      subtitle={mode === 'photo' ? 'Tómale una foto a la factura y la IA llena todo.' : mode === 'paste' ? 'Pega notificaciones, SMS o tu estado de cuenta.' : 'Escribe como hablas. Caudal entiende montos, fechas y cuentas.'}
      footer={
        <div className="flex items-center gap-3">
          <span className="text-sm text-mute" aria-live="polite">
            {drafts.length ? `${ready.length} de ${drafts.length} listos` : ''}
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
            <div className="input flex items-center gap-2 pr-1.5">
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
                {EXAMPLES.map((ex) => (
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

        {mode === 'photo' && keyNeeded ? <KeyNeeded what="leer tus facturas" onClose={onClose} /> : null}
        {mode === 'paste' && keyNeeded ? <KeyNeeded what="leer el texto de tu banco" onClose={onClose} /> : null}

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
            {drafts.map((d) => (
              <DraftCard key={d.key} d={d} data={data} multi={drafts.length > 1} today={today} money={money} onEdit={(p) => edit(d.key, p)} onOpen={() => openFull(d)} locale={ctx.s.locale} currencyOf={(id) => ctx.acc.get(id ?? '')?.currency ?? ctx.s.baseCurrency} />
            ))}
          </ul>
        ) : null}
      </div>
    </Sheet>
  )
}

function DraftCard({
  d,
  data,
  multi,
  today,
  money,
  onEdit,
  onOpen,
  locale,
  currencyOf,
}: {
  d: CapDraft
  data: AppData
  multi: boolean
  today: ISODate
  money: (c: number, o?: { currency?: string; sign?: boolean }) => string
  onEdit: (p: Partial<CapDraft>) => void
  onOpen: () => void
  locale: string
  currencyOf: (id: string | undefined) => string
}) {
  const cat = d.categoryId ? data.categories.find((c) => c.id === d.categoryId) : undefined
  const cur = currencyOf(d.accountId)
  const [amtText, setAmtText] = useState(d.amount ? String(d.amount / 100) : '')
  const [lastAmt, setLastAmt] = useState(d.amount)
  if (d.amount !== lastAmt) {
    setLastAmt(d.amount)
    if (d.amount !== parseAmount(amtText)) setAmtText(d.amount ? (d.amount / 100).toFixed(currencyDecimals(cur)).replace(/\.00$/, '') : '')
  }
  const cats = data.categories.filter((c) => !c.archived && c.kind === (d.type === 'income' ? 'income' : 'expense'))
  const accounts = data.accounts.filter((a) => !a.archived)
  const problem = !d.amount ? 'Falta el monto' : !d.accountId ? 'Elige una cuenta' : d.type === 'transfer' && (!d.toAccountId || d.toAccountId === d.accountId) ? 'Elige la cuenta de destino' : ''
  const future = diffDays(d.date, today) > 0
  return (
    <li className={`rounded-[20px] bg-raised p-3.5 anim-rise ${multi && !d.include ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-3">
        {multi ? (
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#3d5cf5]" checked={d.include} onChange={(e) => onEdit({ include: e.target.checked })} aria-label={`Incluir ${d.payee || 'movimiento'}`} />
        ) : null}
        <Tile icon={d.type === 'transfer' ? 'Repeat' : (cat?.icon ?? 'CircleDashed')} color={cat?.color ?? 'gray'} size={36} />
        <input
          className="min-w-0 flex-1 rounded-[8px] bg-transparent px-1 py-1 font-semibold outline-none focus:bg-surface"
          value={d.payee}
          placeholder={d.type === 'transfer' ? 'Transferencia' : 'Concepto'}
          aria-label="Concepto"
          onChange={(e) => onEdit({ payee: e.target.value })}
          maxLength={80}
        />
        <span className="flex items-center gap-1">
          <span className={`text-sm font-semibold ${d.type === 'income' ? 'text-pos' : 'text-mute'}`} aria-hidden="true">
            {d.type === 'income' ? '+' : d.type === 'transfer' ? '' : '−'}
          </span>
          <input
            className="num w-[92px] rounded-[8px] bg-transparent px-1 py-1 text-right font-semibold outline-none focus:bg-surface"
            inputMode="decimal"
            value={amtText}
            placeholder="0"
            aria-label={`Monto en ${cur}`}
            onChange={(e) => {
              const t = e.target.value.replace(/[^\d.,]/g, '')
              setAmtText(t)
              const c = parseAmount(t)
              setLastAmt(c)
              onEdit({ amount: c })
            }}
          />
        </span>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5 pl-0 sm:pl-[48px]">
        {d.type !== 'transfer' ? (
          <select className="chip pr-2" value={d.categoryId ?? ''} onChange={(e) => onEdit({ categoryId: e.target.value || undefined })} aria-label="Categoría">
            <option value="">Sin categoría</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}
        <select className="chip pr-2" value={d.accountId ?? ''} onChange={(e) => onEdit({ accountId: e.target.value || undefined })} aria-label={d.type === 'transfer' ? 'Desde' : 'Cuenta'}>
          <option value="">Cuenta…</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {d.type === 'transfer' ? (
          <select className="chip pr-2" value={d.toAccountId ?? ''} onChange={(e) => onEdit({ toAccountId: e.target.value || undefined })} aria-label="Hacia">
            <option value="">Hacia…</option>
            {accounts
              .filter((a) => a.id !== d.accountId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        ) : null}
        <label className="chip relative">
          <span>{fmtRelDay(d.date, locale, today)}</span>
          <input type="date" className="absolute inset-0 opacity-0" value={d.date} onChange={(e) => e.target.value && onEdit({ date: e.target.value })} aria-label="Fecha" />
        </label>
        <button type="button" className="chip text-link" onClick={onOpen}>
          Más opciones
        </button>
      </div>
      {problem || d.dup || future || d.tags.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5 sm:pl-[48px]">
          {problem ? (
            <span className="badge badge-warn">
              <TriangleAlert size={12} aria-hidden="true" /> {problem}
            </span>
          ) : null}
          {d.dup ? (
            <span className="badge badge-warn">
              <TriangleAlert size={12} aria-hidden="true" /> Posible duplicado
            </span>
          ) : null}
          {future ? <span className="badge">Fecha futura</span> : null}
          {d.tags.map((t) => (
            <span key={t} className="badge">
              #{t}
            </span>
          ))}
        </div>
      ) : null}
      {d.items?.length ? (
        <details className="mt-2 text-sm sm:pl-[48px]">
          <summary className="cursor-pointer text-mute">Artículos de la factura ({d.items.length})</summary>
          <ul className="mt-1.5">
            {d.items.map((it, i) => (
              <li key={i} className="flex justify-between gap-3 py-0.5">
                <span className="truncate">{it.name}</span>
                <span className="num text-mute">{it.amount ? money(it.amount, { currency: cur }) : ''}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  )
}
