import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Camera, CreditCard, Lock, Wallet } from 'lucide-react'
import type { Account, AccountType, BudgetMethod, Freq, Recurring } from '../data/types'
import { store } from '../data/store'
import { useToday } from '../app/state'
import { accountTypeInfo, defaultCategories, defaultSettings, FREQ_LABEL, HOME, localeGuess, METHODS, REGIONS } from '../data/defaults'
import { buildDemo } from '../data/demo'
import { CURRENCIES } from '../lib/money'
import { addDays, daysInMonth, parseISO, toISO, type ISODate } from '../lib/dates'
import { uid } from '../lib/text'
import { AmountInput, Field } from '../ui/Field'
import { Logo } from '../ui/Logo'
import { Tile } from '../ui/bits'
import { toast } from '../ui/toast'
import { WEB } from '../app/target'
import { markBackup, readBackup } from './files'
import { checkAvailable, useSync } from './sync'
import { SyncJoinForm } from './SyncJoin'
import { Sheet } from '../ui/Sheet'

const ACC_CHOICES: AccountType[] = ['checking', 'cash', 'credit', 'savings', 'wallet']

/** The next 15th or last day of the month, whichever comes first. */
function nextPayday(today: ISODate): ISODate {
  const d = parseISO(today)
  const last = daysInMonth(d.getFullYear(), d.getMonth())
  if (d.getDate() <= 15) return toISO(new Date(d.getFullYear(), d.getMonth(), 15, 12))
  if (d.getDate() <= last) return toISO(new Date(d.getFullYear(), d.getMonth(), last, 12))
  return addDays(today, 1)
}

const FEATURES = [
  { icon: Wallet, title: 'Cuánto puedes gastar hoy', body: 'Un número claro que ya descuenta tus pagos fijos y tu ahorro.' },
  { icon: Camera, title: 'Captura en segundos', body: 'Escribe «350 colmado», dicta o tómale foto a la factura.' },
  { icon: CreditCard, title: 'Tarjetas sin intereses', body: 'Cuánto pagar de cada tarjeta, hasta qué día, y los pagos que vienen.' },
  { icon: Lock, title: 'Tus datos son tuyos', body: WEB ? 'Se quedan en tu dispositivo, con modo privado y bloqueo con PIN.' : 'Privados para ti, con modo privado y bloqueo con PIN.' },
]

export function Onboarding() {
  const today = useToday()
  const fid = useId()
  const guess = localeGuess()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [locale, setLocale] = useState(REGIONS.some((r) => r.locale === guess.locale) ? guess.locale : HOME.locale)
  const [currency, setCurrency] = useState(guess.currency)
  const [method, setMethod] = useState<BudgetMethod>('flex')
  const [accType, setAccType] = useState<AccountType>('checking')
  const [accName, setAccName] = useState('Débito')
  const [balance, setBalance] = useState<number | null>(null)
  const [days, setDays] = useState({ cutDay: '', dueDay: '' })
  const [pay, setPay] = useState<number | null>(null)
  const [freq, setFreq] = useState<Freq>('semimonthly')
  const [payDate, setPayDate] = useState<ISODate>(() => nextPayday(today))
  const [busy, setBusy] = useState(false)
  const [joining, setJoining] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const stepRef = useRef<HTMLDivElement>(null)
  const sync = useSync()
  const total = 4

  // Each step starts at its top, and so does the app after the last one.
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    stepRef.current?.focus({ preventScroll: true })
    return () => window.scrollTo(0, 0)
  }, [step])

  // A device that already uses Caudal can hand over its data with the sync code.
  useEffect(() => {
    if (WEB) void checkAvailable()
  }, [])

  // Coming from another copy of Caudal (in Claude, or another phone): start from its backup.
  const restore = async (f: File | undefined) => {
    if (!f) return
    const b = await readBackup(f)
    if ('error' in b) return toast(b.error, { tone: 'error' })
    const r = store.importAll(b.raw)
    if (!r.ok) return toast('No se pudo restaurar el respaldo.', { tone: 'error' })
    markBackup()
    toast(`Respaldo restaurado: ${r.count} elementos`)
  }

  const demo = () => {
    setBusy(true)
    const d = buildDemo(defaultSettings({ baseCurrency: currency, locale, createdAt: Date.now() }), today)
    store.bulk({
      settings: d.settings,
      txs: d.txs,
      lists: [
        ...d.categories.map((item) => ({ kind: 'categories' as const, item })),
        ...d.accounts.map((item) => ({ kind: 'accounts' as const, item })),
        ...d.recurring.map((item) => ({ kind: 'recurring' as const, item })),
        ...d.goals.map((item) => ({ kind: 'goals' as const, item })),
        ...d.budgets.map((item) => ({ kind: 'budgets' as const, item })),
        ...d.rules.map((item) => ({ kind: 'rules' as const, item })),
        ...d.businesses.map((item) => ({ kind: 'businesses' as const, item })),
        ...d.receivables.map((item) => ({ kind: 'receivables' as const, item })),
        ...d.clients.map((item) => ({ kind: 'clients' as const, item })),
      ],
    })
  }

  const finish = () => {
    setBusy(true)
    const now = Date.now()
    const s = defaultSettings({ baseCurrency: currency, locale, method, onboarded: true, createdAt: now })
    if (name.trim()) s.name = name.trim().slice(0, 40)
    const info = accountTypeInfo(accType)
    const debt = accType === 'credit'
    const acc: Account = {
      id: uid(),
      name: accName.trim() || info.label,
      type: accType,
      currency,
      opening: (debt ? -1 : 1) * (balance ?? 0),
      openingDate: today,
      color: 'blue',
      icon: info.icon,
      liquid: info.liquid,
      order: 0,
      createdAt: now,
    }
    if (debt) for (const k of ['cutDay', 'dueDay'] as const) if (Number(days[k]) >= 1 && Number(days[k]) <= 31) acc[k] = Number(days[k])
    const lists: { kind: 'categories' | 'accounts' | 'recurring'; item: unknown }[] = [...defaultCategories().map((item) => ({ kind: 'categories' as const, item })), { kind: 'accounts', item: acc }]
    if (pay) {
      const r: Recurring = {
        id: uid(),
        name: 'Sueldo',
        type: 'income',
        amount: pay,
        freq,
        nextDate: payDate,
        accountId: debt ? undefined : acc.id,
        categoryId: 'salario',
        subscription: false,
        history: [{ date: today, amount: pay }],
        active: true,
        remindDays: 0,
        createdAt: now,
      }
      if (!r.accountId) delete r.accountId
      lists.push({ kind: 'recurring', item: r })
    }
    store.bulk({ settings: s, lists })
  }

  const next = () => setStep(Math.min(total, step + 1))
  const back = () => setStep(Math.max(0, step - 1))

  if (step === 0) {
    return (
      <main className="min-h-dvh bg-canvas px-5 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex min-h-[calc(100dvh-48px)] max-w-[1080px] flex-col gap-10 lg:flex-row lg:items-center lg:gap-16">
          <div className="flex flex-1 flex-col justify-center">
            <Logo size={40} word />
            <h1 className="display mt-10 text-[44px] sm:text-[64px] lg:text-[76px]">
              Tu dinero,
              <br />
              claro y al día.
            </h1>
            <p className="mt-5 max-w-[46ch] text-[17px] text-mute">Caudal te dice cuánto puedes gastar hoy, qué pagos vienen y cómo vas con tus metas. Sin hojas de cálculo.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button type="button" className="btn btn-primary h-[52px] px-7 text-base" onClick={next}>
                Empezar
              </button>
              <button type="button" className="btn btn-soft h-[52px] px-7 text-base" onClick={demo} disabled={busy}>
                Probar con datos de ejemplo
              </button>
            </div>
            <p className="mt-4 text-[13px] text-faint">Los datos de ejemplo se borran con un toque cuando quieras empezar en serio.</p>
            {WEB ? (
              <p className="mt-1 text-[13px] text-mute">
                ¿Ya usabas Caudal?{' '}
                {sync.available === 'yes' ? (
                  <>
                    <button type="button" className="link inline-flex min-h-[44px] items-center font-semibold" onClick={() => setJoining(true)}>
                      Sincronizar con mi otro dispositivo
                    </button>{' '}
                    o{' '}
                  </>
                ) : null}
                <button type="button" className="link inline-flex min-h-[44px] items-center font-semibold" onClick={() => file.current?.click()}>
                  {sync.available === 'yes' ? 'restaurar un respaldo' : 'Restaurar un respaldo'}
                </button>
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
              </p>
            ) : null}
          </div>
          <ul className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <li key={f.title} className="card">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-brand text-white">
                  <f.icon size={21} aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-[17px]">{f.title}</h2>
                <p className="mt-1 text-sm text-mute">{f.body}</p>
              </li>
            ))}
          </ul>
        </div>
        {joining ? (
          <Sheet open onClose={() => setJoining(false)} title="Sincronizar con mi otro dispositivo" subtitle="Trae aquí los datos de tu otro teléfono o computadora.">
            <SyncJoinForm askKeep={false} onJoined={() => setJoining(false)} />
          </Sheet>
        ) : null}
      </main>
    )
  }

  return (
    <main className="min-h-dvh bg-canvas px-5 pt-[max(16px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex min-h-[calc(100dvh-40px)] max-w-[560px] flex-col">
        <div className="flex items-center gap-3 py-2">
          <button type="button" className="icon-btn -ml-2" onClick={back} aria-label="Atrás">
            <ArrowLeft size={22} aria-hidden="true" />
          </button>
          <div className="flex flex-1 gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step} aria-label={`Paso ${step} de ${total}`}>
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={`h-1 flex-1 rounded-full ${i < step ? 'bg-ink' : 'bg-raised'}`} />
            ))}
          </div>
        </div>

        <div ref={stepRef} tabIndex={-1} className="anim-rise flex flex-1 flex-col pt-6 outline-none" key={step}>
          {step === 1 ? (
            <>
              <h1 className="display text-[34px]">¿Dónde manejas tu dinero?</h1>
              <p className="mt-2 text-mute">Así formateamos fechas, montos y tu moneda principal.</p>
              <div className="mt-8 flex flex-col gap-5">
                <Field label="¿Cómo te llamamos? (opcional)" htmlFor={`${fid}-name`}>
                  <input id={`${fid}-name`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" />
                </Field>
                <Field label="País o región" htmlFor={`${fid}-loc`}>
                  <select
                    id={`${fid}-loc`}
                    className="input"
                    value={locale}
                    onChange={(e) => {
                      setLocale(e.target.value)
                      const r = REGIONS.find((x) => x.locale === e.target.value)
                      if (r) setCurrency(r.currency)
                    }}
                  >
                    {REGIONS.map((r) => (
                      <option key={r.locale} value={r.locale}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Moneda principal" htmlFor={`${fid}-cur`} hint="Puedes tener cuentas en otras monedas.">
                  <select id={`${fid}-cur`} className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </>
          ) : step === 2 ? (
            <>
              <h1 className="display text-[34px]">¿Cómo quieres presupuestar?</h1>
              <p className="mt-2 text-mute">Puedes cambiarlo cuando quieras en Ajustes.</p>
              <div className="mt-8 flex flex-col gap-2.5" role="radiogroup" aria-label="Método de presupuesto">
                {METHODS.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={method === m.id} onClick={() => setMethod(m.id)} className={`flex items-start gap-3 rounded-[20px] p-4 text-left transition-colors ${method === m.id ? 'bg-raised ring-2 ring-[var(--c-ink)]' : 'bg-surface hover:bg-raised'}`}>
                    <span className={`mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${method === m.id ? 'border-ink' : 'border-line'}`} aria-hidden="true">
                      {method === m.id ? <span className="h-2.5 w-2.5 rounded-full bg-ink" /> : null}
                    </span>
                    <span>
                      <span className="flex flex-wrap items-center gap-2 font-semibold">
                        {m.name}
                        {m.id === 'flex' ? <span className="badge badge-brand">Recomendado</span> : null}
                      </span>
                      <span className="mt-0.5 block text-sm text-mute">{m.desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : step === 3 ? (
            <>
              <h1 className="display text-[34px]">Tu primera cuenta</h1>
              <p className="mt-2 text-mute">La que más usas. Después agregas las demás.</p>
              <div className="mt-8 flex flex-col gap-5">
                <fieldset>
                  <legend className="label">Tipo</legend>
                  <div className="flex flex-wrap gap-2">
                    {ACC_CHOICES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        className="chip"
                        aria-pressed={accType === t}
                        onClick={() => {
                          setAccType(t)
                          setAccName(accountTypeInfo(t).label.replace('Cuenta de ', '').replace(/^\w/, (c) => c.toUpperCase()))
                        }}
                      >
                        {accountTypeInfo(t).label}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <Field label="Nombre" htmlFor={`${fid}-an`}>
                  <input id={`${fid}-an`} className="input" value={accName} onChange={(e) => setAccName(e.target.value)} maxLength={40} placeholder="Ej. Popular, BHD, Efectivo…" />
                </Field>
                <Field label={accType === 'credit' ? '¿Cuánto debes hoy?' : '¿Cuánto tienes hoy?'} htmlFor={`${fid}-bal`} hint="Mira tu app del banco. Si no lo sabes, déjalo en cero y lo ajustas luego.">
                  <AmountInput id={`${fid}-bal`} value={balance} onChange={setBalance} currency={currency} large />
                </Field>
                {accType === 'credit' ? (
                  <div>
                    <div className="grid grid-cols-2 gap-4">
                      {(
                        [
                          ['cutDay', 'Día de corte', 'Ej. 27'],
                          ['dueDay', 'Último día para pagar', 'Ej. 18'],
                        ] as const
                      ).map(([k, label, ph]) => (
                        <Field key={k} label={label} htmlFor={`${fid}-${k}`}>
                          <input id={`${fid}-${k}`} className="input num" inputMode="numeric" autoComplete="off" value={days[k]} placeholder={ph} onChange={(e) => setDays({ ...days, [k]: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
                        </Field>
                      ))}
                    </div>
                    <p className="hint">Salen en tu estado de cuenta. Si no los tienes a mano, los pones después en Tarjetas.</p>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <h1 className="display text-[34px]">¿Cuánto te pagan?</h1>
              <p className="mt-2 text-mute">Con esto calculamos cuánto puedes gastar cada día. Es opcional.</p>
              <div className="mt-8 flex flex-col gap-5">
                <Field label="Cada pago" htmlFor={`${fid}-pay`}>
                  <AmountInput id={`${fid}-pay`} value={pay} onChange={setPay} currency={currency} large />
                </Field>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <Field label="Frecuencia" htmlFor={`${fid}-fr`}>
                    <select id={`${fid}-fr`} className="input" value={freq} onChange={(e) => setFreq(e.target.value as Freq)}>
                      {(['weekly', 'biweekly', 'semimonthly', 'monthly'] as Freq[]).map((f) => (
                        <option key={f} value={f}>
                          {FREQ_LABEL[f]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Próximo pago" htmlFor={`${fid}-pd`}>
                    <input id={`${fid}-pd`} type="date" className="input" value={payDate} min={today} onChange={(e) => e.target.value && setPayDate(e.target.value)} />
                  </Field>
                </div>
                <div className="flex items-start gap-3 rounded-[20px] bg-surface p-4 text-sm text-mute">
                  <Tile icon="Lightbulb" color="yellow" size={32} />
                  <p>Después puedes agregar tus pagos fijos (alquiler, luz, internet) y suscripciones para que «Disponible hoy» sea exacto.</p>
                </div>
              </div>
            </>
          )}

          <div className="mt-auto flex flex-col gap-2 pt-10">
            {step < total ? (
              <button type="button" className="btn btn-primary h-[52px] text-base" onClick={next}>
                Continuar
              </button>
            ) : (
              <button type="button" className="btn btn-primary h-[52px] text-base" onClick={finish} disabled={busy}>
                {pay ? 'Listo, ver mi dinero' : 'Omitir y terminar'}
              </button>
            )}
          </div>
        </div>
      </div>
    </main>
  )
}
