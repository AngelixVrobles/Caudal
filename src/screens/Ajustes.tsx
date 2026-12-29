import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ChevronRight, Cloud, CloudOff, Copy, Download, Eye, EyeOff, ExternalLink, FileSpreadsheet, Keyboard, KeyRound, Loader2, LockKeyhole, MonitorDown,
  MonitorSmartphone, Plus, RefreshCw, RotateCcw, ShieldCheck, Trash2, TriangleAlert, Unplug, Upload, X,
} from 'lucide-react'
import type { BudgetMethod, Category, Rule, Settings, Theme } from '../data/types'
import { store, useData, useSettings, useStatus } from '../data/store'
import { openSheet, togglePrivacy, useDerived, useUI } from '../app/state'
import { useAI, aiAvailable, checkApiKey, setApiKey, useKeyHint } from '../features/ai'
import { installDesktop, useDesktop } from '../features/desktop'
import { canFullscreen, toggleFullscreen, useFullscreen } from '../features/fullscreen'
import { downloadBackup, markBackup, readBackup, saveFile, savedMessage, txsCsv, useLastBackup } from '../features/files'
import { installApp, useInstall } from '../features/install'
import { checkAvailable, destroySync, enableSync, formatCode, getCode, leaveSync, syncNow, useSync } from '../features/sync'
import { SyncJoinForm } from '../features/SyncJoin'
import { PrivateStatus, onlineName } from '../features/Dictation'
import { refreshLocal, setCloudDictation, useDictSetup } from '../features/voice'
import { agoText, syncErrorText } from '../features/syncText'
import { WEB } from '../app/target'
import { diffDays, toISO } from '../lib/dates'
import { clearPin, lockNow, pinSupported, usePinOn } from '../features/pin'
import { PinSetupSheet } from '../features/PinLock'
import { AmountInput, Segmented, Toggle } from '../ui/Field'
import { PageHead, Tile } from '../ui/bits'
import { Confirm, type ConfirmReq } from '../ui/Confirm'
import { toast } from '../ui/toast'
import { REGIONS } from '../data/defaults'
import { CURRENCIES, fmtNumber } from '../lib/money'

// --- layout pieces ------------------------------------------------------------------------------

function Section({ id, title, sub, children }: { id: string; title: string; sub?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="card scroll-mt-4 xl:-scroll-mt-4" id={`s-${id}`}>
      <h2 id={id} className="text-[19px] leading-tight">
        {title}
      </h2>
      {sub ? <p className="mt-1 text-[14px] text-mute">{sub}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Row({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-2 border-t border-divider py-4 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0 sm:max-w-[52%]">
        <label htmlFor={htmlFor} className="font-medium">
          {label}
        </label>
        {hint ? <p className="mt-0.5 text-[13px] text-mute">{hint}</p> : null}
      </div>
      <div className="w-full sm:w-auto sm:min-w-[240px]">{children}</div>
    </div>
  )
}

// --- sections ------------------------------------------------------------------------------------

const METHODS: { value: BudgetMethod; label: string; body: string }[] = [
  { value: 'flex', label: 'Flexible', body: 'Fijos y ahorro primero; todo lo demás sale de una sola bolsa. El más simple.' },
  { value: 'categories', label: 'Por categorías', body: 'Un límite para cada categoría de gasto.' },
  { value: 'zero', label: 'Base cero', body: 'Asignas todo tu ingreso hasta que no quede nada sin plan.' },
  { value: '503020', label: '50/30/20', body: 'Necesidades, deseos y ahorro en proporciones fijas.' },
]

function Profile({ s, save }: { s: Settings; save: (p: Partial<Settings>) => void }) {
  const data = useData()
  const fid = useId()
  const [name, setName] = useState(s.name ?? '')
  const locked = data.txs.length > 0
  const regions = REGIONS.some((r) => r.locale === s.locale) ? REGIONS : [{ locale: s.locale, label: s.locale, currency: s.baseCurrency }, ...REGIONS]
  const changeCurrency = (code: string) => {
    if (code === s.baseCurrency || locked) return
    // Nothing is recorded yet, so accounts in the old currency only change their label.
    const relabel = data.accounts.filter((a) => a.currency === s.baseCurrency).map((a) => ({ kind: 'accounts' as const, item: { ...a, currency: code } }))
    if (relabel.length) store.bulk({ lists: relabel })
    save({ baseCurrency: code })
  }
  return (
    <Section id="perfil" title="Perfil y región">
      <Row label="Tu nombre" hint="Para saludarte en Inicio. Opcional." htmlFor={`${fid}-n`}>
        <input
          id={`${fid}-n`}
          className="input"
          value={name}
          maxLength={40}
          autoComplete="given-name"
          placeholder="¿Cómo te llamas?"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            const v = name.trim()
            if (v !== (s.name ?? '')) save({ name: v || undefined })
          }}
        />
      </Row>
      <Row label="País y formato" hint="Cómo se escriben fechas y cifras." htmlFor={`${fid}-l`}>
        <select id={`${fid}-l`} className="input" value={s.locale} onChange={(e) => save({ locale: e.target.value })}>
          {regions.map((r) => (
            <option key={r.locale} value={r.locale}>
              {r.label}
            </option>
          ))}
        </select>
      </Row>
      <Row
        label="Moneda principal"
        hint={locked ? 'Se fija al registrar movimientos. Para otra moneda, crea una cuenta en esa moneda.' : 'En la que ves totales y presupuestos.'}
        htmlFor={`${fid}-c`}
      >
        <select id={`${fid}-c`} className="input" value={s.baseCurrency} disabled={locked} onChange={(e) => changeCurrency(e.target.value)}>
          {CURRENCIES.some((c) => c.code === s.baseCurrency) ? null : <option value={s.baseCurrency}>{s.baseCurrency}</option>}
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} · {c.name}
            </option>
          ))}
        </select>
      </Row>
      <Rates s={s} save={save} />
    </Section>
  )
}

function RateRow({ code, s, save, used }: { code: string; s: Settings; save: (p: Partial<Settings>) => void; used: boolean }) {
  const fid = useId()
  const [text, setText] = useState(s.rates[code] ? String(s.rates[code]) : '')
  const commit = () => {
    const n = Number(text.replace(/\s/g, '').replace(',', '.'))
    if (!text.trim()) return
    if (!Number.isFinite(n) || n <= 0) {
      setText(s.rates[code] ? String(s.rates[code]) : '')
      toast('Escribe un tipo de cambio mayor que cero.', { tone: 'error' })
      return
    }
    if (n !== s.rates[code]) save({ rates: { ...s.rates, [code]: n } })
  }
  const missing = used && !s.rates[code]
  return (
    <li className="flex items-center gap-2 py-1.5">
      <label htmlFor={`${fid}-r`} className="w-[72px] shrink-0 text-[15px] font-medium">
        1 {code} =
      </label>
      <div className={`input flex flex-1 items-center gap-2 ${missing ? 'border-warn' : ''}`}>
        <input
          id={`${fid}-r`}
          inputMode="decimal"
          className="num w-full bg-transparent outline-none"
          value={text}
          placeholder="0.00"
          aria-invalid={missing || undefined}
          onChange={(e) => setText(e.target.value.replace(/[^\d.,\s]/g, ''))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
          }}
        />
        <span className="shrink-0 text-sm font-semibold text-mute">{s.baseCurrency}</span>
      </div>
      {!used ? (
        <button
          type="button"
          className="icon-btn"
          aria-label={`Quitar ${code}`}
          onClick={() => {
            const next = { ...s.rates }
            delete next[code]
            save({ rates: next })
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      ) : (
        <span className="w-11 shrink-0" aria-hidden="true" />
      )}
    </li>
  )
}

function Rates({ s, save }: { s: Settings; save: (p: Partial<Settings>) => void }) {
  const data = useData()
  const fid = useId()
  const used = new Set([...data.accounts, ...data.clients].flatMap((x) => (x.currency && x.currency !== s.baseCurrency ? [x.currency] : [])))
  const codes = [...new Set([...used, ...Object.keys(s.rates)])].filter((c) => c !== s.baseCurrency).sort()
  const free = CURRENCIES.filter((c) => c.code !== s.baseCurrency && !codes.includes(c.code))
  return (
    <div className="border-t border-divider pt-4">
      <div className="font-medium">Tipos de cambio</div>
      <p className="mt-0.5 text-[13px] text-mute">Para sumar cuentas y mensualidades en otras monedas. Actualízalos cuando quieras; no se consultan solos.</p>
      {codes.length ? (
        <ul className="mt-3 max-w-[420px]">
          {codes.map((c) => (
            <RateRow key={c} code={c} s={s} save={save} used={used.has(c)} />
          ))}
        </ul>
      ) : null}
      <div className="mt-3 max-w-[420px]">
        <label htmlFor={`${fid}-add`} className="sr-only">
          Agregar una moneda
        </label>
        <select
          id={`${fid}-add`}
          className="input"
          value=""
          onChange={(e) => {
            const c = e.target.value
            if (c) save({ rates: { ...s.rates, [c]: s.rates[c] ?? 1 } })
          }}
        >
          <option value="">+ Agregar una moneda…</option>
          {free.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} · {c.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

function BudgetPrefs({ s, save }: { s: Settings; save: (p: Partial<Settings>) => void }) {
  const fid = useId()
  const [buffer, setBuffer] = useState<number | null>(s.buffer || null)
  const [income, setIncome] = useState<number | null>(s.income || null)
  return (
    <Section id="presupuesto" title="Presupuesto">
      <fieldset>
        <legend className="font-medium">Método</legend>
        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {METHODS.map((m) => (
            <label key={m.value} className={`flex cursor-pointer gap-3 rounded-2xl border p-3.5 transition-colors ${s.method === m.value ? 'border-brand bg-brand/10' : 'border-line hover:bg-raised'}`}>
              <input type="radio" name={`${fid}-m`} className="mt-1 h-4 w-4 shrink-0 accent-[#3d5cf5]" checked={s.method === m.value} onChange={() => save({ method: m.value })} />
              <span>
                <span className="block font-semibold">{m.label}</span>
                <span className="mt-0.5 block text-[13px] text-mute">{m.body}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-5">
        <Row label="Tu mes empieza el día" hint="Si cobras a fin de mes, elige tu día de pago: el periodo irá de pago a pago." htmlFor={`${fid}-d`}>
          <select id={`${fid}-d`} className="input" value={s.startDay} onChange={(e) => save({ startDay: Number(e.target.value) })}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d === 1 ? '1 (inicio de mes)' : d}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Colchón de seguridad" hint="Dinero que «Disponible hoy» nunca cuenta como libre." htmlFor={`${fid}-b`}>
          <div onBlur={() => (buffer ?? 0) !== s.buffer && save({ buffer: Math.max(0, buffer ?? 0) })}>
            <AmountInput id={`${fid}-b`} value={buffer} onChange={setBuffer} />
          </div>
        </Row>
        <Row label="Ingreso mensual esperado" hint="Solo se usa si no tienes ingresos recurrentes registrados." htmlFor={`${fid}-i`}>
          <div onBlur={() => (income ?? undefined) !== s.income && save({ income: income && income > 0 ? income : undefined })}>
            <AmountInput id={`${fid}-i`} value={income} onChange={setIncome} />
          </div>
        </Row>
      </div>
    </Section>
  )
}

function Look({ s, save }: { s: Settings; save: (p: Partial<Settings>) => void }) {
  const ui = useUI()
  const full = useFullscreen()
  const dk = useDesktop()
  return (
    <Section id="apariencia" title="Apariencia">
      <Row label="Tema">
        <Segmented<Theme>
          label="Tema"
          value={s.theme}
          onChange={(theme) => save({ theme })}
          options={[
            { value: 'dark', label: 'Oscuro' },
            { value: 'light', label: 'Claro' },
            { value: 'system', label: 'Automático' },
          ]}
        />
      </Row>
      <div className="border-t border-divider pt-3">
        <Toggle checked={ui.privacy} onChange={togglePrivacy} label="Ocultar montos" description={<>Difumina las cifras hasta que pases el cursor o las toques.<span className="mouse-only"> Atajo: P.</span></>} />
      </div>
      {canFullscreen() && !dk.inApp ? (
        <div className="border-t border-divider pt-3">
          <Toggle
            checked={full}
            onChange={() => void toggleFullscreen()}
            label="Pantalla completa"
            description={
              <>
                Oculta {WEB ? 'la barra del navegador' : 'la barra de Claude y la del navegador'}. Sal con <span className="mouse-only">Esc o con </span>este mismo botón.
                <span className="mouse-only"> Atajo: F.</span>
              </>
            }
          />
        </div>
      ) : null}
    </Section>
  )
}

function Security() {
  const pinOn = usePinOn()
  const [setup, setSetup] = useState(false)
  const [ask, setAsk] = useState<ConfirmReq | null>(null)
  if (!pinSupported())
    return (
      <Section id="seguridad" title="Bloqueo con PIN">
        <p className="text-[14px] text-mute">Este navegador no permite el bloqueo con PIN.</p>
      </Section>
    )
  return (
    <Section id="seguridad" title="Bloqueo con PIN" sub="Pide un PIN al abrir Caudal en este dispositivo y lo bloquea tras un minuto en segundo plano. El PIN no sale de aquí.">
      <div className="flex flex-wrap items-center gap-2">
        {pinOn ? (
          <>
            <span className="badge badge-pos mr-1">
              <ShieldCheck size={12} aria-hidden="true" /> Activado
            </span>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => lockNow()}>
              <LockKeyhole size={16} aria-hidden="true" /> Bloquear ahora
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSetup(true)}>
              Cambiar PIN
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                setAsk({
                  title: '¿Quitar el PIN?',
                  body: 'Caudal se abrirá sin pedir PIN en este dispositivo.',
                  label: 'Quitar PIN',
                  danger: true,
                  run: () => {
                    clearPin()
                    toast('PIN quitado')
                  },
                })
              }
            >
              Quitar PIN
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setSetup(true)}>
            <LockKeyhole size={16} aria-hidden="true" /> Crear PIN
          </button>
        )}
      </div>
      {setup ? (
        <PinSetupSheet onClose={() => setSetup(false)} />
      ) : null}
      {ask ? <Confirm req={ask} onClose={() => setAsk(null)} /> : null}
    </Section>
  )
}

/** Where the person creates a key. */
const CONSOLE_URL = 'https://platform.claude.com/'

const KEY_ERRORS = {
  bad_key: 'Anthropic no reconoce esta clave. Cópiala de nuevo, completa, desde la consola.',
  no_access: 'Esta clave no tiene acceso a Claude. Revisa sus permisos en la consola de Anthropic.',
  offline: 'Sin conexión. Conecta la clave cuando tengas internet.',
  unknown: 'No pudimos comprobar la clave ahora mismo. Intenta de nuevo en un momento.',
} as const

/** The web app: Claude through the person's own Anthropic key, kept on this device only. */
function WebAiPrefs({ s, save }: { s: Settings; save: (p: Partial<Settings>) => void }) {
  const hint = useKeyHint()
  const fid = useId()
  const [key, setKey] = useState('')
  const [editing, setEditing] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')

  const connect = async (e: FormEvent) => {
    e.preventDefault()
    const k = key.trim()
    if (!k) return setError('Pega tu clave de API de Anthropic.')
    if (/\s/.test(k)) return setError('La clave no lleva espacios. Cópiala de nuevo, completa.')
    setChecking(true)
    setError('')
    const r = await checkApiKey(k)
    if (r !== 'ok') {
      setChecking(false)
      return setError(KEY_ERRORS[r])
    }
    const ok = await setApiKey(k)
    setChecking(false)
    if (!ok) return setError('Este navegador no deja guardar la clave. Revisa que no estés en una ventana privada.')
    setKey('')
    setEditing(false)
    if (!s.ai) save({ ai: true })
    toast('Claude quedó conectado en este dispositivo.', { tone: 'ok' })
  }

  const remove = async () => {
    await setApiKey(null)
    setEditing(false)
    toast('Quitaste la clave de este dispositivo.')
  }

  const form = (
    <form onSubmit={(e) => void connect(e)} noValidate className="flex flex-col gap-3">
      <ol className="list-decimal space-y-1 pl-5 text-[14px]">
        <li>
          Entra a la{' '}
          <a href={CONSOLE_URL} target="_blank" rel="noopener noreferrer" className="link inline-flex items-center gap-1 font-semibold">
            consola de Anthropic <ExternalLink size={13} aria-hidden="true" />
            <span className="sr-only">(se abre en otra pestaña)</span>
          </a>{' '}
          y crea una clave de API.
        </li>
        <li>Ponle un límite de gasto mensual en la consola, por ejemplo 5 dólares.</li>
        <li>Pégala aquí.</li>
      </ol>
      <div>
        <label htmlFor={`${fid}-key`} className="font-medium">
          Clave de API de Anthropic
        </label>
        <input
          id={`${fid}-key`}
          name="anthropic-api-key"
          type="password"
          className="input mt-1.5 w-full font-mono text-[15px]"
          placeholder="sk-ant-…"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={key}
          onChange={(e) => {
            setKey(e.target.value)
            if (error) setError('')
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fid}-err` : undefined}
          data-1p-ignore
          data-lpignore="true"
        />
        {error ? (
          <p id={`${fid}-err`} role="alert" className="mt-1.5 text-[13px] text-neg">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary btn-sm" disabled={checking}>
          {checking ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <KeyRound size={16} aria-hidden="true" />}
          {checking ? 'Comprobando…' : 'Conectar'}
        </button>
        {editing ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setEditing(false), setKey(''), setError(''))}>
            Cancelar
          </button>
        ) : null}
      </div>
    </form>
  )

  return (
    <Section id="ia" title="Inteligencia artificial" sub="Claude lee la foto de tus facturas, convierte el texto de tu banco en movimientos, categoriza y responde en el Asistente.">
      {hint && !editing ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge badge-pos">
              <ShieldCheck size={12} aria-hidden="true" /> Conectada
            </span>
            <span className="text-[14px] text-mute">
              Clave que termina en <span className="font-mono text-ink" translate="no">{hint}</span>
            </span>
          </div>
          <Toggle
            checked={s.ai}
            onChange={(v) => save({ ai: v })}
            label="Funciones con Claude"
            description="Apagadas, Caudal no le envía nada a Claude, aunque la clave siga guardada."
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setEditing(true)}>
              <KeyRound size={16} aria-hidden="true" /> Cambiar clave
            </button>
            <button type="button" className="btn btn-ghost btn-sm text-neg" onClick={() => void remove()}>
              <Trash2 size={16} aria-hidden="true" /> Quitar clave
            </button>
          </div>
        </div>
      ) : (
        form
      )}
      <p className="mt-4 text-[13px] text-mute">
        Cada factura o pregunta cuesta unos centavos de dólar y se cobra a tu cuenta de Anthropic, aparte de tu plan de Claude. La clave se guarda solo en este
        dispositivo: no se sincroniza ni va en los respaldos.
      </p>
    </Section>
  )
}

function AiPrefs({ s, save }: { s: Settings; save: (p: Partial<Settings>) => void }) {
  const ai = useAI()
  if (WEB) return <WebAiPrefs s={s} save={save} />
  return (
    <Section id="ia" title="Inteligencia artificial">
      <Toggle
        checked={s.ai}
        onChange={(v) => save({ ai: v })}
        label="Funciones con Claude"
        description="Leer facturas, pegar estados de cuenta, categorizar y el Asistente. Apagadas, Caudal no le envía nada a Claude."
      />
      {s.ai && !aiAvailable() && ai.state === 'off' ? <p className="mt-2 text-[13px] text-mute">Esta vista no permite IA. Se activarán donde sí esté disponible.</p> : null}
    </Section>
  )
}

/** The web app's dictation: on this device by default; the browser's online service only if the person turns it on. */
function DictationPrefs() {
  const s = useDictSetup()
  useEffect(() => {
    void refreshLocal()
  }, [])
  return (
    <Section id="dictado" title="Dictado" sub="Di tus gastos en lugar de escribirlos: «350 colmado con débito».">
      {s.api ? (
        <div className="flex flex-col gap-4">
          <PrivateStatus s={s} />
          {s.local !== 'available' && s.local !== 'checking' && s.local !== 'unknown' ? (
            <div className="border-t border-divider pt-3">
              <Toggle
                checked={s.cloud}
                onChange={setCloudDictation}
                label={`Usar ${onlineName(s)}`}
                description={`Lo que dices se envía a ${s.vendor ?? 'un servicio en línea'} para convertirlo en texto. Apagado, Caudal solo dicta en privado.`}
              />
            </div>
          ) : null}
          <p className="text-[13px] text-mute">Esta elección es solo para este dispositivo: no se sincroniza.</p>
        </div>
      ) : (
        <p className="text-[15px]">Este navegador no permite dictar. El dictado privado funciona en Chrome para computadora.</p>
      )}
    </Section>
  )
}

const GROUP_LABEL: Record<Category['group'], string> = { needs: 'Necesidad', wants: 'Deseo', savings: 'Ahorro', income: 'Ingreso' }
const FLEX_LABEL: Record<Category['flex'], string> = { fixed: 'fijo', flexible: 'flexible', nonmonthly: 'no mensual' }

function CatRow({ c }: { c: Category }) {
  const { businesses } = useData()
  const biz = c.businessId ? businesses.find((b) => b.id === c.businessId) : undefined
  return (
    <li>
      <button type="button" className="row-btn py-2" onClick={() => openSheet({ kind: 'category', category: c })}>
        <Tile icon={c.icon} color={c.color} size={34} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{c.name}</span>
          <span className="block text-[12px] text-mute">{biz ? `Negocio · ${biz.name}` : c.kind === 'income' ? 'Ingreso' : `${GROUP_LABEL[c.group]} · ${FLEX_LABEL[c.flex]}`}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-mute" aria-hidden="true" />
      </button>
    </li>
  )
}

/** Categories shown of each kind before asking for all of them. */
const FEW = 8

function Categories() {
  const data = useData()
  const [showArchived, setShowArchived] = useState(false)
  const [all, setAll] = useState(false)
  const live = data.categories.filter((c) => !c.archived)
  const archived = data.categories.filter((c) => c.archived)
  const groups = [
    { title: 'Gastos', list: live.filter((c) => c.kind === 'expense') },
    { title: 'Ingresos', list: live.filter((c) => c.kind === 'income') },
  ]
  return (
    <Section id="categorias" title="Categorías" sub="Toca una para cambiar su nombre, ícono, grupo o archivarla.">
      <div className="grid gap-5 lg:grid-cols-2">
        {groups.map((g) => (
          <div key={g.title}>
            <h3 className="eyebrow mb-1.5">
              {g.title} · {g.list.length}
            </h3>
            <ul>
              {(all ? g.list : g.list.slice(0, FEW)).map((c) => (
                <CatRow key={c.id} c={c} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'category' })}>
          <Plus size={16} aria-hidden="true" /> Nueva categoría
        </button>
        {groups.some((g) => g.list.length > FEW) ? (
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Ver menos' : `Ver todas (${live.length})`}
          </button>
        ) : null}
        {archived.length ? (
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? 'Ocultar archivadas' : `Ver archivadas (${archived.length})`}
          </button>
        ) : null}
      </div>
      {showArchived && archived.length ? (
        <ul className="mt-2 opacity-80">
          {archived.map((c) => (
            <CatRow key={c.id} c={c} />
          ))}
        </ul>
      ) : null}
    </Section>
  )
}

function Rules() {
  const data = useData()
  const { ctx } = useDerived()
  const rules = [...data.rules].sort((a, b) => b.createdAt - a.createdAt)
  const drop = (r: Rule) => {
    store.remove('rules', r.id)
    toast('Regla borrada', { action: { label: 'Deshacer', run: () => store.upsert('rules', r) } })
  }
  return (
    <Section id="reglas" title="Reglas automáticas" sub="Cuando un concepto contiene la palabra, Caudal elige la categoría por ti.">
      {rules.length ? (
        <ul className="divide-y divide-divider">
          {rules.map((r) => {
            const c = ctx.cat.get(r.categoryId)
            return (
              <li key={r.id} className="flex items-center gap-3 py-2">
                <Tile icon={c?.icon ?? 'CircleDashed'} color={c?.color} size={30} />
                <span className="min-w-0 flex-1 text-[15px]">
                  <span className="font-medium">«{r.match}»</span> <span className="text-mute">→</span> {c?.name ?? 'Categoría borrada'}
                  {r.rename ? <span className="text-mute"> · se renombra a {r.rename}</span> : null}
                </span>
                <button type="button" className="icon-btn" aria-label={`Borrar la regla «${r.match}»`} onClick={() => drop(r)}>
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-[14px] text-mute">Aún no tienes reglas. Cuando cambies la categoría de un movimiento, Caudal te ofrecerá crear una.</p>
      )}
    </Section>
  )
}

function DesktopPrefs() {
  const dk = useDesktop()
  if (!dk.d || (dk.install === 'unavailable' && !dk.inApp)) return null
  const d = dk.d
  const install = () => installDesktop(d, () => dk.setInstall('installed'))
  const ask = async (name: 'notifications' | 'menu-bar') => {
    if (!d.permissions) return
    try {
      const r = await d.permissions.request([name])
      dk.setPerm({ ...dk.perm, ...r })
    } catch {
      toast('No se pudo pedir el permiso. Revísalo en la configuración de tu sistema e intenta de nuevo.', { tone: 'error' })
    }
  }
  const perms: { name: 'notifications' | 'menu-bar'; label: string; hint: string }[] = [
    { name: 'notifications', label: 'Recordatorios de pagos', hint: 'Un aviso el día antes de cada cargo programado.' },
    { name: 'menu-bar', label: 'Total en la barra de menús', hint: 'Tu «Disponible hoy» siempre a la vista.' },
  ]
  return (
    <Section id="escritorio" title="App de escritorio" sub="Caudal en su propia ventana, sin la barra de Claude, con su ícono en el Dock o la barra de tareas.">
      {dk.inApp ? (
        d.permissions ? (
          perms.map((p) => {
            const st = dk.perm[p.name]
            return (
              <Row key={p.name} label={p.label} hint={p.hint}>
                {st === 'granted' ? (
                  <span className="badge badge-pos">
                    <ShieldCheck size={12} aria-hidden="true" /> Activado
                  </span>
                ) : st === 'denied' ? (
                  <span className="text-[13px] text-mute">Bloqueado en la configuración de tu sistema.</span>
                ) : st === 'unavailable' ? (
                  <span className="text-[13px] text-mute">No disponible en este sistema.</span>
                ) : (
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => void ask(p.name)}>
                    Activar
                  </button>
                )}
              </Row>
            )
          })
        ) : (
          <p className="text-[14px] text-mute">Estás usando la app instalada.</p>
        )
      ) : dk.install === 'installed' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge badge-pos">
            <ShieldCheck size={12} aria-hidden="true" /> Instalada
          </span>
          {d.install.open ? (
            <button type="button" className="btn btn-soft btn-sm" onClick={() => void d.install.open?.()}>
              Abrir la app
            </button>
          ) : null}
        </div>
      ) : (
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void install()}>
          <MonitorDown size={16} aria-hidden="true" /> Instalar app
        </button>
      )}
    </Section>
  )
}

/** The web app: install it from the browser, so it opens like any other app. */
function InstallPrefs() {
  const inst = useInstall()
  if (!WEB) return null
  return (
    <Section id="instalar" title="Instalar Caudal" sub="En tu pantalla de inicio se abre como una app: a pantalla completa, sin la barra del navegador y también sin conexión.">
      {inst.standalone ? (
        <span className="badge badge-pos">
          <ShieldCheck size={12} aria-hidden="true" /> Estás usando la app instalada
        </span>
      ) : inst.installed ? (
        <p className="text-[14px] text-mute">Caudal quedó instalada. Ábrela desde tu pantalla de inicio o tus apps.</p>
      ) : inst.canPrompt ? (
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void installApp()}>
          <MonitorDown size={16} aria-hidden="true" /> Instalar Caudal
        </button>
      ) : inst.ios ? (
        <p className="text-[14px]">
          Toca el botón Compartir de Safari y elige agregarla a la pantalla de inicio. Instalada, el iPhone conserva tus datos aunque pases días sin abrirla; en
          Safari podrían borrarse si pasas una semana sin usarla.
        </p>
      ) : (
        <p className="text-[14px]">Abre el menú de tu navegador y elige instalar la app o agregarla a la pantalla de inicio. En Chrome y Edge también aparece un botón en la barra de direcciones.</p>
      )}
    </Section>
  )
}

/** The web app: the same data on the phone and the computer, encrypted on each device. */
function SyncPrefs({ ask }: { ask: (r: ConfirmReq) => void }) {
  const sync = useSync()
  const data = useData()
  const s = useSettings()
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const on = sync.phase !== 'off'
  const code = on ? getCode() : null

  useEffect(() => {
    if (WEB) void checkAvailable()
  }, [])
  if (!WEB) return null

  const enable = async () => {
    setBusy(true)
    setError('')
    const r = await enableSync()
    setBusy(false)
    if (!r.ok) return setError(syncErrorText(r.error))
    setShown(true)
  }
  const copy = async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(formatCode(code))
      toast('Código copiado', { tone: 'ok' })
    } catch {
      setShown(true)
    }
  }
  const hasOwnData = !s.demo && (data.txs.length > 0 || data.accounts.length > 0)

  const status = (() => {
    switch (sync.phase) {
      case 'starting':
      case 'syncing':
        return { icon: Loader2, spin: true, text: 'Sincronizando…', tone: 'text-mute' }
      case 'idle':
        return { icon: Cloud, spin: false, text: 'Sincronizado', tone: 'text-pos' }
      case 'offline':
        return { icon: CloudOff, spin: false, text: 'Sin conexión: se sincroniza al volver', tone: 'text-mute' }
      default:
        return { icon: TriangleAlert, spin: false, text: syncErrorText(sync.error), tone: 'text-warn' }
    }
  })()
  const S = status.icon

  return (
    <Section id="sync" title="Sincronizar dispositivos" sub="Los mismos datos en tu teléfono y tu computadora, cifrados en cada dispositivo con un código que solo tú tienes.">
      {on ? (
        <div className="flex flex-col gap-4">
          <p className={`flex items-center gap-2 text-[14px] font-medium ${status.tone}`}>
            <S size={16} className={status.spin ? 'animate-spin' : ''} aria-hidden="true" />
            <span role="status">{status.text}</span>
            {sync.phase === 'idle' && sync.last ? <span className="font-normal text-mute">· {agoText(sync.last)}</span> : null}
          </p>
          <div className="rounded-2xl bg-sunken p-3.5">
            <div className="text-[13px] text-mute">Código de sincronización</div>
            <div className="mt-1 font-mono text-[18px] tracking-wider tabular-nums" aria-live="polite" translate="no">
              {shown && code ? formatCode(code) : '•••••-•••••-•••••-•••••'}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setShown((v) => !v)} aria-pressed={shown}>
                {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                {shown ? 'Ocultar' : 'Mostrar'}
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => void copy()}>
                <Copy size={16} aria-hidden="true" /> Copiar
              </button>
            </div>
            <p className="mt-2 text-[13px] text-mute">
              Escríbelo en tu otro dispositivo, en Ajustes → Sincronizar dispositivos. Guárdalo bien: con él se pueden ver tus datos, y sin él nadie puede
              recuperarlos de la nube.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-soft btn-sm" onClick={() => void syncNow()} disabled={sync.phase === 'syncing' || sync.phase === 'starting'}>
              <RefreshCw size={16} aria-hidden="true" /> Sincronizar ahora
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                ask({
                  title: 'Dejar de sincronizar aquí',
                  body: 'Este dispositivo conserva sus datos, pero ya no recibirá ni enviará cambios. Tus otros dispositivos siguen sincronizados.',
                  label: 'Dejar de sincronizar',
                  run: () => void leaveSync().then(() => toast('Este dispositivo dejó de sincronizar.')),
                })
              }
            >
              <Unplug size={16} aria-hidden="true" /> Dejar de sincronizar aquí
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm text-neg"
              onClick={() =>
                ask({
                  title: 'Borrar la copia de la nube',
                  body: 'Se borra la copia cifrada del servidor y todos tus dispositivos dejan de sincronizar. Cada uno conserva los datos que tiene.',
                  label: 'Borrar copia',
                  danger: true,
                  run: () =>
                    void destroySync().then((r) => toast(r.ok ? 'Se borró la copia de la nube.' : syncErrorText(r.error), { tone: r.ok ? 'ok' : 'error' })),
                })
              }
            >
              <Trash2 size={16} aria-hidden="true" /> Borrar la copia de la nube
            </button>
          </div>
        </div>
      ) : sync.available === 'yes' ? (
        <div className="flex flex-col gap-5">
          {sync.error === 'gone' ? <p className="text-[14px] text-warn">{syncErrorText('gone')}</p> : null}
          <div>
            <h3 className="font-semibold">Empieza aquí</h3>
            <p className="mt-0.5 text-[14px] text-mute">Sube una copia cifrada de los datos de este dispositivo y te da el código para tus otros dispositivos.</p>
            <button type="button" className="btn btn-primary btn-sm mt-3" onClick={() => void enable()} disabled={busy}>
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Cloud size={16} aria-hidden="true" />}
              {busy ? 'Activando…' : 'Activar en este dispositivo'}
            </button>
            {error ? (
              <p role="alert" className="mt-2 text-[13px] text-neg">
                {error}
              </p>
            ) : null}
          </div>
          <div className="border-t border-divider pt-4">
            <h3 className="font-semibold">¿Ya la activaste en otro dispositivo?</h3>
            <div className="mt-3">
              <SyncJoinForm askKeep={hasOwnData} />
            </div>
          </div>
        </div>
      ) : sync.available === 'unknown' || sync.available === 'checking' ? (
        <p className="flex items-center gap-2 text-[14px] text-mute">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Comprobando si esta dirección puede sincronizar…
        </p>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-[14px]">
            {sync.available === 'offline'
              ? 'Sin conexión. Conéctate a internet para activar la sincronización.'
              : sync.available === 'no_db'
                ? `Esta dirección (${location.host}) todavía no ve la base de datos. En Vercel, abre el proyecto de esta misma dirección, ve a Storage y conecta Upstash for Redis (es gratis). Después, en Deployments, abre el menú «…» del último y elige Redeploy.`
                : sync.available === 'db_partial'
                  ? `Esta dirección (${location.host}) tiene una base de datos, pero le faltan la dirección y la clave REST de Upstash (KV_REST_API_URL y KV_REST_API_TOKEN). En Vercel, ve a Storage, abre la base de datos, elige «Connect Project» con este proyecto y todos los entornos, y luego haz Redeploy.`
                : 'Para sincronizar, publica Caudal en tu propia cuenta de Vercel con una base de datos Upstash; las dos son gratis. Mientras tanto, pasa tus datos con un respaldo.'}
          </p>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => void checkAvailable(true)}>
            <RefreshCw size={16} aria-hidden="true" /> Volver a comprobar
          </button>
        </div>
      )}
    </Section>
  )
}

function lastBackupText(at: number | null, today: string): string {
  if (at === null) return 'Aún no has descargado un respaldo en este dispositivo.'
  const days = diffDays(today, toISO(new Date(at)))
  return `Último respaldo: ${days <= 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`}.`
}

function DataPrefs({ s, ask }: { s: Settings; ask: (r: ConfirmReq) => void }) {
  const data = useData()
  const st = useStatus()
  const sync = useSync()
  const synced = WEB && sync.phase !== 'off'
  const alsoThere = synced ? ' También se borran en tus otros dispositivos sincronizados.' : ''
  const { ctx, today } = useDerived()
  const file = useRef<HTMLInputElement>(null)
  const counts = `${fmtNumber(data.txs.length, s.locale)} movimientos · ${data.accounts.length} cuentas · ${data.goals.length} metas`

  const last = useLastBackup()
  const csv = async () => {
    const r = await saveFile(`caudal-movimientos-${today}.csv`, txsCsv(data.txs, ctx))
    const m = savedMessage(r, 'CSV')
    if (m) toast(m.text, { tone: m.tone })
  }
  const restore = async (f: File | undefined) => {
    if (!f) return
    const b = await readBackup(f)
    if ('error' in b) return toast(b.error, { tone: 'error' })
    ask({
      title: 'Restaurar respaldo',
      body: `Se combinarán ${fmtNumber(b.items, s.locale)} elementos con tus datos actuales. Lo que tenga el mismo identificador se reemplaza; lo demás se conserva.`,
      label: 'Restaurar',
      run: () => {
        const r = store.importAll(b.raw)
        // The file just restored is itself a recent copy.
        if (r.ok) markBackup()
        toast(r.ok ? `Respaldo restaurado: ${fmtNumber(r.count, s.locale)} elementos` : 'No se pudo restaurar el respaldo.', { tone: r.ok ? 'ok' : 'error' })
      },
    })
  }

  return (
    <Section id="datos" title="Tus datos">
      <div className="flex items-start gap-3 rounded-2xl bg-sunken p-3.5">
        {WEB ? (
          synced ? (
            <Cloud size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
          ) : (
            <MonitorSmartphone size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
          )
        ) : st.mode === 'local' ? (
          <CloudOff size={20} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
        ) : (
          <Cloud size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
        )}
        <div className="text-[14px]">
          <div className="font-medium">
            {WEB
              ? synced
                ? 'Guardado en este dispositivo y sincronizado, cifrado, con los otros.'
                : 'Guardado solo en este dispositivo. Nadie más puede verlo.'
              : st.mode === 'local'
                ? 'Modo local: tus datos viven solo en este navegador.'
                : st.mode === 'db'
                  ? st.pending
                    ? 'Guardando cambios…'
                    : 'Guardado en tu cuenta de Claude. Solo tú puedes verlo.'
                  : 'Conectando…'}
          </div>
          <div className="mt-0.5 text-mute">{counts}</div>
          {WEB ? <div className="mt-0.5 text-mute">{lastBackupText(last, today)}</div> : null}
        </div>
      </div>
      {WEB ? (
        <p className="mt-3 text-[13px] text-mute">
          {synced
            ? 'La sincronización también copia lo que borras: un respaldo de vez en cuando te protege de un error.'
            : 'Si borras los datos del navegador o cambias de teléfono, el respaldo es tu copia.'}{' '}
          ¿Vienes de Caudal en Claude? Descarga allí el respaldo, en Ajustes, y restáuralo aquí.
        </p>
      ) : null}
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <button type="button" className="btn btn-soft justify-start" onClick={() => void downloadBackup()}>
          <Download size={18} aria-hidden="true" /> Descargar respaldo
        </button>
        <button type="button" className="btn btn-soft justify-start" onClick={() => file.current?.click()} disabled={st.readOnly}>
          <Upload size={18} aria-hidden="true" /> Restaurar respaldo
        </button>
        <button type="button" className="btn btn-soft justify-start" onClick={() => void csv()} disabled={!data.txs.length}>
          <FileSpreadsheet size={18} aria-hidden="true" /> Exportar movimientos (CSV)
        </button>
        <button type="button" className="btn btn-soft justify-start" onClick={() => openSheet({ kind: 'csv' })} disabled={st.readOnly}>
          <FileSpreadsheet size={18} aria-hidden="true" /> Importar CSV de tu banco
        </button>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          void restore(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <div className="mt-6 border-t border-divider pt-4">
        <h3 className="font-semibold text-neg">Zona de cuidado</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {s.demo ? (
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() =>
                ask({
                  title: 'Borrar los datos de ejemplo',
                  body: `Se borran las cuentas, movimientos, metas, clientes, el negocio y las deudas de ejemplo, y empiezas a configurar Caudal con tus datos reales.${alsoThere}`,
                  label: 'Borrar y empezar',
                  danger: true,
                  run: () => void store.wipe().then(() => toast('Listo. Empecemos con tus datos.')),
                })
              }
            >
              <RotateCcw size={16} aria-hidden="true" /> Borrar ejemplo y empezar
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={st.readOnly}
            onClick={() =>
              ask({
                title: 'Borrar todos tus datos',
                body: `Se borran para siempre tus cuentas, movimientos, presupuestos, metas, negocios, lo que te deben y tus ajustes.${alsoThere} Descarga un respaldo antes si quieres conservar algo.`,
                label: 'Borrar todo',
                danger: true,
                typeWord: 'BORRAR',
                run: () => void store.wipe().then(() => toast('Tus datos se borraron.')),
              })
            }
          >
            <Trash2 size={16} aria-hidden="true" /> Borrar todos mis datos
          </button>
        </div>
      </div>
    </Section>
  )
}

// --- index -------------------------------------------------------------------------------------------

const INDEX: [string, string][] = [
  ['perfil', 'Perfil y región'],
  ['presupuesto', 'Presupuesto'],
  ['apariencia', 'Apariencia'],
  ['seguridad', 'PIN'],
  ['ia', 'IA'],
  ['dictado', 'Dictado'],
  ['categorias', 'Categorías'],
  ['reglas', 'Reglas'],
  ['escritorio', 'Escritorio'],
  ['instalar', 'Instalar'],
  ['sync', 'Sincronizar'],
  ['datos', 'Tus datos'],
]

/** The sections, always in view: a row of chips that scrolls, or a list beside them on a wide screen. */
function SettingsIndex() {
  const row = useRef<HTMLUListElement>(null)
  const [here, setHere] = useState<string[]>([])
  const [at, setAt] = useState('perfil')
  // Set while the screen moves to the section just picked: that one stays marked, even if it cannot reach the top.
  const going = useRef(0)
  const settle = () => {
    clearTimeout(going.current)
    going.current = window.setTimeout(() => (going.current = 0), 250)
  }
  useEffect(() => {
    const els = INDEX.map(([id]) => document.getElementById(`s-${id}`)).filter((e) => !!e)
    setHere(els.map((e) => e.id.slice(2)))
    // The section being read is the last one whose top has reached the place where the index leaves them.
    const look = () => {
      if (going.current) return settle()
      const line = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + 80
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
      const passed = els.filter((e) => e.getBoundingClientRect().top <= line)
      const now = end ? els[els.length - 1] : passed[passed.length - 1]
      setAt((now ?? els[0]).id.slice(2))
    }
    look()
    window.addEventListener('scroll', look, { passive: true })
    window.addEventListener('resize', look)
    return () => {
      window.removeEventListener('scroll', look)
      window.removeEventListener('resize', look)
    }
  }, [])
  useEffect(() => {
    const ul = row.current
    const chip = ul?.querySelector<HTMLElement>('[aria-current]')
    if (ul && chip) ul.scrollTo({ left: chip.offsetLeft - (ul.clientWidth - chip.offsetWidth) / 2 })
  }, [at, here])
  const open = (id: string) => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setAt(id)
    settle()
    document.getElementById(`s-${id}`)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
  }
  return (
    <nav aria-label="Secciones de Ajustes" className="sticky top-[var(--topbar,0px)] z-[2] -mx-4 mb-2 bg-canvas py-2 sm:-mx-6 lg:-mx-10 xl:top-10 xl:order-2 xl:m-0 xl:p-0">
      <ul ref={row} className="scroll-x relative flex gap-2 px-4 sm:px-6 lg:px-10 xl:flex-col xl:items-start xl:gap-1 xl:px-0">
        {INDEX.filter(([id]) => here.includes(id)).map(([id, label]) => (
          <li key={id} className="shrink-0">
            <button type="button" className={`chip xl:min-h-[38px] ${at === id ? 'is-on' : 'xl:bg-transparent xl:text-mute'}`} aria-current={at === id ? 'true' : undefined} onClick={() => open(id)}>
              {label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

// --- screen -----------------------------------------------------------------------------------------

export function Ajustes() {
  const s = useSettings()
  const [ask, setAsk] = useState<ConfirmReq | null>(null)
  const save = (p: Partial<Settings>) => store.saveSettings({ ...store.data.settings!, ...p })
  return (
    <div>
      <PageHead
        title="Ajustes"
        sub="Tu región, cómo presupuestas, la seguridad y tus datos."
        actions={
          <button type="button" className="btn btn-ghost btn-sm max-lg:hidden" onClick={() => openSheet({ kind: 'shortcuts' })}>
            <Keyboard size={16} aria-hidden="true" /> Atajos de teclado
          </button>
        }
      />
      <div className="xl:grid xl:grid-cols-[minmax(0,860px)_180px] xl:items-start xl:gap-10">
        <SettingsIndex />
        <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
          <Profile s={s} save={save} />
          <BudgetPrefs s={s} save={save} />
          <Look s={s} save={save} />
          <Security />
          <AiPrefs s={s} save={save} />
          {WEB ? <DictationPrefs /> : null}
          <Categories />
          <Rules />
          <DesktopPrefs />
          <InstallPrefs />
          <SyncPrefs ask={setAsk} />
          <DataPrefs s={s} ask={setAsk} />
          <p className="pb-4 text-center text-[13px] text-mute">Caudal · Tus finanzas, claras y privadas.</p>
        </div>
      </div>
      {ask ? <Confirm req={ask} onClose={() => setAsk(null)} /> : null}
    </div>
  )
}
