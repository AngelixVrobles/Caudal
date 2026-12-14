import { useId, useState } from 'react'
import { ArrowLeft, Bell, Camera, Lock, Wallet } from 'lucide-react'
import type { Account, AccountType, BudgetMethod, Freq, Recurring } from '../data/types'
import { store } from '../data/store'
import { useToday } from '../app/state'
import { accountTypeInfo, defaultCategories, defaultSettings, FREQ_LABEL, localeGuess, METHODS } from '../data/defaults'
import { buildDemo } from '../data/demo'
import { CURRENCIES } from '../lib/money'
import { addDays, daysInMonth, parseISO, toISO, type ISODate } from '../lib/dates'
import { uid } from '../lib/text'
import { AmountInput, Field } from '../ui/Field'
import { Logo } from '../ui/Logo'
import { Tile } from '../ui/bits'

export const REGIONS: { locale: string; label: string; currency: string }[] = [
  { locale: 'es-MX', label: 'México', currency: 'MXN' },
  { locale: 'es-CO', label: 'Colombia', currency: 'COP' },
  { locale: 'es-AR', label: 'Argentina', currency: 'ARS' },
  { locale: 'es-CL', label: 'Chile', currency: 'CLP' },
  { locale: 'es-PE', label: 'Perú', currency: 'PEN' },
  { locale: 'es-ES', label: 'España', currency: 'EUR' },
  { locale: 'es-US', label: 'Estados Unidos', currency: 'USD' },
  { locale: 'es-UY', label: 'Uruguay', currency: 'UYU' },
  { locale: 'es-EC', label: 'Ecuador', currency: 'USD' },
  { locale: 'es-GT', label: 'Guatemala', currency: 'GTQ' },
  { locale: 'es-CR', label: 'Costa Rica', currency: 'CRC' },
  { locale: 'es-DO', label: 'República Dominicana', currency: 'DOP' },
  { locale: 'es-BO', label: 'Bolivia', currency: 'BOB' },
  { locale: 'es-PY', label: 'Paraguay', currency: 'PYG' },
  { locale: 'es-PA', label: 'Panamá', currency: 'PAB' },
  { locale: 'es-HN', label: 'Honduras', currency: 'HNL' },
  { locale: 'es-NI', label: 'Nicaragua', currency: 'NIO' },
  { locale: 'es-VE', label: 'Venezuela', currency: 'VES' },
]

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
  { icon: Camera, title: 'Captura en segundos', body: 'Escribe «85 tacos», dicta o toma foto del ticket.' },
  { icon: Bell, title: 'Sin sorpresas', body: 'Suscripciones, alzas de precio y pagos que vienen, con aviso.' },
  { icon: Lock, title: 'Tus datos son tuyos', body: 'Privados para ti, con modo privado y bloqueo con PIN.' },
]

export function Onboarding() {
  const today = useToday()
  const fid = useId()
  const guess = localeGuess()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [locale, setLocale] = useState(REGIONS.some((r) => r.locale === guess.locale) ? guess.locale : 'es-MX')
  const [currency, setCurrency] = useState(guess.currency)
  const [method, setMethod] = useState<BudgetMethod>('flex')
  const [accType, setAccType] = useState<AccountType>('checking')
  const [accName, setAccName] = useState('Débito')
  const [balance, setBalance] = useState<number | null>(null)
  const [pay, setPay] = useState<number | null>(null)
  const [freq, setFreq] = useState<Freq>('semimonthly')
  const [payDate, setPayDate] = useState<ISODate>(() => nextPayday(today))
  const [busy, setBusy] = useState(false)
  const total = 4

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

        <div className="anim-rise flex flex-1 flex-col pt-6" key={step}>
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
                  <input id={`${fid}-an`} className="input" value={accName} onChange={(e) => setAccName(e.target.value)} maxLength={40} placeholder="Ej. BBVA, Nu, Efectivo…" />
                </Field>
                <Field label={accType === 'credit' ? '¿Cuánto debes hoy?' : '¿Cuánto tienes hoy?'} htmlFor={`${fid}-bal`} hint="Mira tu app del banco. Si no lo sabes, déjalo en cero y lo ajustas luego.">
                  <AmountInput id={`${fid}-bal`} value={balance} onChange={setBalance} currency={currency} large />
                </Field>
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
                  <p>Después puedes agregar tus pagos fijos (renta, luz, internet) y suscripciones para que «Disponible hoy» sea exacto.</p>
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
