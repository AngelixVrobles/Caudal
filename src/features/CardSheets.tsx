// The windows of a credit card: adding or editing it, paying it, and writing down what its statement says.
import { useId, useState, type ReactNode } from 'react'
import { Archive, ArchiveRestore, CircleAlert, CircleCheck, Info, Scale, Trash2, TriangleAlert } from 'lucide-react'
import type { Account, AccountType, ColorKey, Tx } from '../data/types'
import { store, useData } from '../data/store'
import { openSheet, useDerived } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { AmountInput, Field, RateField, Segmented, Toggle } from '../ui/Field'
import { AccountSelect, ColorPicker } from '../ui/pickers'
import { Money, useMoney } from '../ui/Money'
import { focusError } from '../ui/focus'
import { toast } from '../ui/toast'
import { ACCOUNT_TYPES, isDebtType } from '../data/defaults'
import { CURRENCIES, currencySymbol, currencyWord, parseRate } from '../lib/money'
import { diffDays, fmtDay, fmtOn, type ISODate } from '../lib/dates'
import { uid } from '../lib/text'
import { between } from '../engine/finance'
import { dueAfter, interestAhead, nextDay, plannedNow, prevDay, type CardState } from '../engine/cards'
import { defaultAccount } from '../engine/parse'
import type { Ends } from './forms'

type Pays = NonNullable<Account['pays']>

const dayOf = (s: string): number | null => {
  const n = Number(s)
  return s && n >= 1 && n <= 31 ? n : null
}

function DayInput({ id, value, onChange, placeholder, invalid }: { id: string; value: string; onChange: (v: string) => void; placeholder: string; invalid?: boolean }) {
  return <input id={id} className="input num" inputMode="numeric" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder={placeholder} aria-invalid={invalid || undefined} />
}

const TONES = { pos: ['text-pos', CircleCheck], warn: ['text-warn', TriangleAlert], neg: ['text-neg', CircleAlert], info: ['text-mute', Info] } as const

/** A line that says what comes out of what was typed, as it changes. */
function Outcome({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  const [color, I] = TONES[tone]
  return (
    <p className="flex items-start gap-2 text-[14px] leading-snug" role="status">
      <I size={17} className={`mt-px shrink-0 ${color}`} aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

// --- adding and editing ----------------------------------------------------------------------------------

/** What the two days mean, in words: the way to notice they are wrong, or the wrong way round. */
function DatesLine({ cut, due }: { cut: number | null; due: number | null }) {
  const { ctx, today } = useDerived()
  const loc = ctx.s.locale
  if (!cut || !due)
    return <p className="hint">{cut || due ? 'Falta el otro día.' : 'Los dos salen en tu estado de cuenta. Con ellos te avisamos en Inicio y te decimos cuánto pagar para no generar intereses.'}</p>
  const last = prevDay(today, cut)
  const until = dueAfter(last, due)
  const days = diffDays(until, last)
  if (days < 10 || days > 31)
    return (
      <Outcome tone="warn">
        Quedan {days} días entre el corte y el pago, y suelen ser de 20 a 25. Revisa que no estén al revés.
      </Outcome>
    )
  const next = nextDay(today, cut)
  return (
    <Outcome tone="pos">
      Cortó el {fmtDay(last, loc)} y se paga hasta el {fmtDay(until, loc)}: {days} días. Vuelve a cortar {fmtOn(next, loc, today)}.
    </Outcome>
  )
}

export function CardSheet({ account, draft, onClose, onDone }: { account?: Account; draft?: Partial<Account> } & Ends) {
  const data = useData()
  const { ctx, bal, today } = useDerived()
  const fid = useId()
  const base = ctx.s.baseCurrency
  const src = account ?? draft ?? {}
  // As it is saved: `account` can bring another type, when a plain account is being turned into a card.
  const saved = account ? data.accounts.find((a) => a.id === account.id) : undefined
  const other = account ? data.accounts.find((a) => a.cardOf === account.id) : undefined
  const [name, setName] = useState(src.name ?? '')
  const [last4, setLast4] = useState(src.last4 ?? '')
  const [currency, setCurrency] = useState(src.currency ?? base)
  const [debt, setDebt] = useState<number | null>(src.opening ? Math.abs(src.opening) : null)
  const [openingDate, setOpeningDate] = useState<ISODate>(src.openingDate ?? today)
  const [limit, setLimit] = useState<number | null>(src.creditLimit ?? null)
  const [cut, setCut] = useState(src.cutDay ? String(src.cutDay) : '')
  const [due, setDue] = useState(src.dueDay ? String(src.dueDay) : '')
  const [left, setLeft] = useState<number | null>(null)
  const [min, setMin] = useState<number | null>(account?.minPayment ?? null)
  const [apr, setApr] = useState(src.apr ? String(src.apr) : '')
  const [pays, setPays] = useState<Pays>(src.pays ?? 'full')
  const [payAmount, setPayAmount] = useState<number | null>(src.payAmount ?? null)
  const [color, setColor] = useState<ColorKey>(src.color ?? (['blue', 'orange', 'teal', 'pink', 'sky', 'yellow', 'green'] as ColorKey[])[data.accounts.filter((a) => a.type === 'credit' && !a.cardOf).length % 7])
  const [dual, setDual] = useState(!!other && !other.archived)
  const [dualLimit, setDualLimit] = useState<number | null>(other?.creditLimit ?? null)
  const [dualDebt, setDualDebt] = useState<number | null>(null)
  const [rate, setRate] = useState('')
  const [tried, setTried] = useState(false)

  const money = useMoney()
  const second = other?.currency ?? (currency === 'USD' ? (base === 'USD' ? 'EUR' : base) : 'USD')
  const foreign = [currency, dual ? second : base].find((c) => c !== base && !ctx.s.rates[c])
  const cutN = dayOf(cut)
  const dueN = dayOf(due)
  const lastCut = cutN ? prevDay(today, cutN) : null
  const ids = account ? [account.id, ...(other ? [other.id] : [])] : []
  const used = (id: string) => data.txs.some((t) => t.accountId === id || t.toAccountId === id)
  const anyUsed = ids.some(used)

  const errors: Record<string, string> = {}
  if (!name.trim()) errors.name = 'Ponle un nombre.'
  if (last4 && last4.length !== 4) errors.last4 = 'Son 4 números.'
  if (cut && !cutN) errors.cut = 'Del 1 al 31.'
  if (due && !dueN) errors.due = 'Del 1 al 31.'
  if (left !== null && left > (debt ?? 0)) errors.left = `Debes ${money(debt ?? 0, { currency })} en total.`
  if (pays === 'fixed' && !payAmount) errors.pay = 'Escribe cuánto pagas.'
  if (foreign && !parseRate(rate)) errors.rate = 'Escribe la tasa de tu banco.'
  const err = (k: string) => (tried ? errors[k] : undefined)

  const save = () => {
    setTried(true)
    if (Object.keys(errors).length) return focusError()
    // What this window does not show (the last statement, the icon) stays as it was.
    const a = { ...(account ?? {}), id: account?.id ?? uid(), name: name.trim().slice(0, 40), type: 'credit', currency, opening: -(debt ?? 0), openingDate, color, icon: account?.icon ?? 'CreditCard', liquid: false, order: account?.order ?? data.accounts.reduce((m, x) => Math.max(m, x.order), -1) + 1, createdAt: account?.createdAt ?? Date.now() } as Account
    // The other currency of a card that is gone stands on its own.
    delete a.cardOf
    const put = <K extends keyof Account>(k: K, v: Account[K] | null | false | '') => {
      if (v) a[k] = v
      else delete a[k]
    }
    const aprN = parseRate(apr)
    put('last4', last4)
    put('creditLimit', limit)
    put('apr', aprN && Math.min(300, aprN))
    put('cutDay', cutN)
    put('dueDay', dueN)
    put('pays', pays !== 'full' && pays)
    put('payAmount', pays === 'fixed' && payAmount)
    // On a new card with its cut day, the minimum typed is that statement's; else it is the usual one.
    const ofStatement = !account && lastCut
    put('minPayment', !ofStatement && min)
    if (ofStatement && (left !== null || min)) a.stmt = { cut: lastCut, balance: left ?? debt ?? 0, ...(min ? { min } : {}) }

    const lists: { kind: 'accounts'; item: Account }[] = [{ kind: 'accounts', item: a }]
    const removes: { kind: 'accounts'; id: string }[] = []
    if (dual) {
      const b = { ...(other ?? { opening: -(dualDebt ?? 0), openingDate: today, createdAt: Date.now() }), id: other?.id ?? uid(), name: `${a.name} ${currencySymbol(second, ctx.s.locale)}`, type: 'credit', currency: second, color, icon: a.icon, liquid: false, order: a.order + 0.5, cardOf: a.id } as Account
      delete b.archived
      if (dualLimit) b.creditLimit = dualLimit
      else delete b.creditLimit
      lists.push({ kind: 'accounts', item: b })
    } else if (other && !other.archived) {
      if (used(other.id) || other.opening) lists.push({ kind: 'accounts', item: { ...other, archived: true } })
      else removes.push({ kind: 'accounts', id: other.id })
    }
    const rateN = foreign && parseRate(rate)
    store.bulk({ lists, removes, ...(rateN && foreign ? { settings: { ...ctx.s, rates: { ...ctx.s.rates, [foreign]: rateN } } } : {}) })
    toast(account ? 'Tarjeta actualizada' : `Tarjeta «${a.name}» creada`)
    onDone(a.id)
  }

  const both = () => [saved, other].filter((x): x is Account => !!x)
  const archive = () => {
    if (!account) return
    const was = both()
    store.bulk({
      lists: was.map((x) => {
        const next: Account = { ...x, archived: true }
        if (account.archived) delete next.archived
        return { kind: 'accounts' as const, item: next }
      }),
    })
    toast(account.archived ? 'Tarjeta restaurada' : 'Tarjeta archivada', { action: { label: 'Deshacer', run: () => store.bulk({ lists: was.map((item) => ({ kind: 'accounts' as const, item })) }) } })
    onDone()
  }
  const del = () => {
    const was = both()
    store.bulk({ removes: was.map((x) => ({ kind: 'accounts' as const, id: x.id })) })
    toast('Tarjeta eliminada', { action: { label: 'Deshacer', run: () => store.bulk({ lists: was.map((item) => ({ kind: 'accounts' as const, item })) }) } })
    onDone()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={account ? 'Editar tarjeta' : 'Nueva tarjeta'}
      footer={
        <div className="flex items-center gap-2">
          {account ? (
            anyUsed ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={archive}>
                {account.archived ? <ArchiveRestore size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}
                {account.archived ? 'Restaurar' : 'Archivar'}
              </button>
            ) : (
              <button type="button" className="btn btn-danger btn-sm" onClick={del}>
                <Trash2 size={16} aria-hidden="true" /> Eliminar
              </button>
            )
          ) : null}
          <button type="button" className="btn btn-primary ml-auto min-w-[120px]" onClick={save}>
            Guardar
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {saved?.type === 'credit' ? (
          <ul className="flex flex-col divide-y divide-divider rounded-[20px] bg-raised px-4">
            {both()
              .filter((x) => x === saved || !x.archived)
              .map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 py-4">
                  <div>
                    <div className="eyebrow">Debes hoy{other && !other.archived ? ` en ${currencyWord(x.currency)}` : ''}</div>
                    <Money cents={-(bal.get(x.id) ?? 0) || 0} currency={x.currency} className="text-[22px] font-semibold" />
                  </div>
                  <button type="button" className="btn btn-soft btn-sm bg-surface" onClick={() => openSheet({ kind: 'adjust', account: x })} aria-label={`Ajustar lo que debes en ${currencyWord(x.currency)}`}>
                    <Scale size={16} aria-hidden="true" /> Ajustar
                  </button>
                </li>
              ))}
          </ul>
        ) : null}
        <div className="grid grid-cols-[1fr_116px] gap-3 sm:gap-4">
          <Field label="Nombre" htmlFor={`${fid}-n`} error={err('name')}>
            <input id={`${fid}-n`} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Visa Popular" maxLength={40} autoComplete="off" aria-invalid={!!err('name') || undefined} autoFocus={!account} data-autofocus={!account ? '' : undefined} />
          </Field>
          <Field label="Termina en" htmlFor={`${fid}-4`} error={err('last4')}>
            <input id={`${fid}-4`} className="input num" inputMode="numeric" value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(-4))} placeholder="1234" autoComplete="off" aria-invalid={!!err('last4') || undefined} />
          </Field>
        </div>
        <div className={account ? '' : 'grid grid-cols-1 gap-4 sm:grid-cols-2'}>
          {account ? null : (
            <Field label="¿Cuánto debes hoy?" htmlFor={`${fid}-b`} hint="Todo, también lo comprado después del corte.">
              <AmountInput id={`${fid}-b`} value={debt} onChange={setDebt} currency={currency} />
            </Field>
          )}
          <Field label="Límite de crédito" htmlFor={`${fid}-l`}>
            <AmountInput id={`${fid}-l`} value={limit} onChange={setLimit} currency={currency} />
          </Field>
        </div>
        <fieldset>
          <legend className="sr-only">Fechas de la tarjeta</legend>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <Field label="Día de corte" htmlFor={`${fid}-cut`} error={err('cut')}>
              <DayInput id={`${fid}-cut`} value={cut} onChange={setCut} placeholder="Ej. 27" invalid={!!err('cut')} />
            </Field>
            <Field label="Último día para pagar" htmlFor={`${fid}-due`} error={err('due')}>
              <DayInput id={`${fid}-due`} value={due} onChange={setDue} placeholder="Ej. 18" invalid={!!err('due')} />
            </Field>
          </div>
          <div className="mt-2">
            <DatesLine cut={cutN} due={dueN} />
          </div>
        </fieldset>
        {!account && lastCut && debt ? (
          <fieldset className="rounded-[16px] bg-raised p-4">
            <legend className="sr-only">Tu último estado de cuenta</legend>
            <p className="text-[14px] text-mute">Del corte del {fmtDay(lastCut, ctx.s.locale)}, si tienes el estado de cuenta a mano:</p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Te falta por pagar" htmlFor={`${fid}-left`} error={err('left')} hint="Vacío: todo lo que debes.">
                <AmountInput id={`${fid}-left`} value={left} onChange={setLeft} currency={currency} ariaInvalid={!!err('left')} />
              </Field>
              <Field label="Pago mínimo" htmlFor={`${fid}-min`} hint="Vacío: lo calculamos.">
                <AmountInput id={`${fid}-min`} value={min} onChange={setMin} currency={currency} />
              </Field>
            </div>
          </fieldset>
        ) : null}
        <div>
          <Toggle checked={dual} onChange={setDual} label={`También tiene balance en ${currencyWord(second)}`} description="La misma tarjeta, con las mismas fechas y un pago aparte." />
          {dual ? (
            <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {other ? null : (
                <Field label={`¿Cuánto debes en ${currencyWord(second)}?`} htmlFor={`${fid}-b2`}>
                  <AmountInput id={`${fid}-b2`} value={dualDebt} onChange={setDualDebt} currency={second} />
                </Field>
              )}
              <Field label={`Límite en ${currencyWord(second)}`} htmlFor={`${fid}-l2`} hint={`Vacío: comparte el límite en ${currencyWord(currency)}.`}>
                <AmountInput id={`${fid}-l2`} value={dualLimit} onChange={setDualLimit} currency={second} />
              </Field>
            </div>
          ) : null}
        </div>
        {foreign ? <RateField id={`${fid}-rate`} code={foreign} value={rate} onChange={setRate} error={err('rate')} /> : null}
        <Field label="Tasa de interés anual (%)" htmlFor={`${fid}-apr`} hint="Sale en tu estado de cuenta. Con ella te decimos cuánto cuesta no pagar todo.">
          <input id={`${fid}-apr`} className="input num" inputMode="decimal" autoComplete="off" value={apr} onChange={(e) => setApr(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Ej. 60" />
        </Field>
        <fieldset>
          <legend className="label">¿Cuánto pagas cada mes?</legend>
          <Segmented<Pays>
            label="Cuánto pagas cada mes"
            value={pays}
            onChange={setPays}
            options={[
              { value: 'full', label: 'Todo' },
              { value: 'min', label: 'El mínimo' },
              { value: 'fixed', label: 'Otro monto' },
            ]}
          />
          {pays === 'fixed' ? (
            <div className="mt-3">
              <Field label="Cada mes pagas" htmlFor={`${fid}-pay`} error={err('pay')}>
                <AmountInput id={`${fid}-pay`} value={payAmount} onChange={setPayAmount} currency={currency} ariaInvalid={!!err('pay')} />
              </Field>
            </div>
          ) : null}
          <p className="hint mt-1.5">Es lo que apartamos de tu disponible para esa fecha.</p>
        </fieldset>
        <ColorPicker value={color} onChange={setColor} />
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold">Más detalles</summary>
          <div className="mt-2 flex flex-col gap-4">
            <Field label="Moneda principal" htmlFor={`${fid}-c`} hint={anyUsed || other ? 'No se puede cambiar: ya tiene movimientos o balance en otra moneda.' : undefined}>
              <select id={`${fid}-c`} className="input" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={anyUsed || !!other}>
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
            </Field>
            {account ? (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Deuda inicial" htmlFor={`${fid}-o`} hint="Para corregir lo que debes hoy usa Ajustar.">
                    <AmountInput id={`${fid}-o`} value={debt} onChange={setDebt} currency={currency} />
                  </Field>
                  <Field label="Fecha de la deuda inicial" htmlFor={`${fid}-od`}>
                    <input id={`${fid}-od`} type="date" className="input" value={openingDate} max={today} onChange={(e) => e.target.value && setOpeningDate(e.target.value)} />
                  </Field>
                </div>
                <Field label="Pago mínimo fijo" htmlFor={`${fid}-mp`} hint="Solo si tu banco pide siempre lo mismo. Vacío: lo calculamos con cada corte.">
                  <AmountInput id={`${fid}-mp`} value={min} onChange={setMin} currency={currency} />
                </Field>
                {!other ? (
                  <Field label="Tipo de cuenta" htmlFor={`${fid}-t`}>
                    <select id={`${fid}-t`} className="input" value="credit" onChange={(e) => openSheet({ kind: 'account', account: { ...account, type: e.target.value as AccountType } }, onDone)}>
                      {ACCOUNT_TYPES.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}
              </>
            ) : null}
          </div>
        </details>
      </div>
    </Sheet>
  )
}

// --- paying it ---------------------------------------------------------------------------------------------

/** The two balances of a card, or its only one, as they stand. */
function useSides(account: Account): CardState[] {
  const { cards } = useDerived()
  const id = account.cardOf ?? account.id
  const mine = cards.filter((c) => c.account.id === id || c.account.cardOf === id)
  return mine.sort((a, b) => Number(!!a.account.cardOf) - Number(!!b.account.cardOf))
}

const sideOptions = (sides: CardState[]) => sides.map((c) => ({ value: c.account.id, label: `En ${currencyWord(c.currency)}` }))

export function CardPaySheet({ account, ...ends }: { account: Account } & Ends) {
  const sides = useSides(account)
  const first = sides.find((c) => c.account.id === account.id && c.debt > 0) ?? sides.find((c) => c.debt > 0) ?? sides[0]
  return first ? <PayWindow sides={sides} first={first} {...ends} /> : null
}

/** What to propose for a balance: what the person said they pay each month, or else what is left. */
const proposed = (c: CardState) => plannedNow(c) || c.left || c.debt || null

function PayWindow({ sides, first, onClose, onDone }: { sides: CardState[]; first: CardState } & Ends) {
  const data = useData()
  const { ctx, bal, today } = useDerived()
  const fid = useId()
  const fmt = useMoney()
  const loc = ctx.s.locale
  const accounts = data.accounts.filter((a) => !a.archived && !isDebtType(a.type))
  /** The account that paid this balance the last time, or the one used most for this. */
  const payer = (x: CardState): string | undefined => {
    const before = x.moves.find((m) => m.tx.type === 'transfer' && m.delta > 0 && accounts.some((a) => a.id === m.tx.accountId))
    return before?.tx.accountId ?? (accounts.length ? defaultAccount({ ...data, accounts }, today, 'transfer') : undefined)
  }
  const [id, setId] = useState(first.account.id)
  const c = sides.find((x) => x.account.id === id) ?? first
  const name = sides[0]?.account.name ?? c.account.name
  const money = (cents: number) => fmt(cents, { currency: c.currency })
  const [amount, setAmount] = useState<number | null>(() => proposed(first))
  const [fromId, setFromId] = useState<string | undefined>(() => payer(first))
  const [out, setOut] = useState<number | null>(null)
  const [date, setDate] = useState<ISODate>(today)
  const [tried, setTried] = useState(false)
  /** The other balance is another payment: its own amount and its own account. */
  const pick = (next: string) => {
    const x = sides.find((s) => s.account.id === next)
    if (!x || x === c) return
    setId(next)
    setAmount(proposed(x))
    setFromId(payer(x))
    setOut(null)
    setTried(false)
  }

  const from = accounts.find((a) => a.id === fromId)
  const cross = !!from && from.currency !== c.currency
  const known = (cur: string) => cur === ctx.s.baseCurrency || !!ctx.s.rates[cur]
  const auto = cross && amount && known(from.currency) && known(c.currency) ? between(ctx, amount, c.currency, from.currency) : null
  const leaves = cross ? (out ?? auto) : amount

  const errors: Record<string, string> = {}
  if (!amount || amount <= 0) errors.amount = 'Escribe cuánto pagas.'
  if (!from) errors.from = accounts.length ? 'Elige de dónde sale.' : 'Primero crea la cuenta de donde sale el dinero.'
  if (cross && !leaves) errors.out = `Escribe cuánto sale en ${currencyWord(from.currency)}.`
  const err = (k: string) => (tried ? errors[k] : undefined)

  const quick = [
    c.left > 0 ? { label: c.cut ? 'Todo el corte' : 'Todo', cents: c.left } : null,
    c.minLeft > 0 && c.minLeft < c.left ? { label: c.minFrom === 'estimate' ? 'El mínimo aprox.' : 'El mínimo', cents: c.minLeft } : null,
    c.debt > c.left && c.debt > 0 ? { label: 'Toda la deuda', cents: c.debt } : null,
  ].filter((q): q is { label: string; cents: number } => !!q)

  const save = () => {
    setTried(true)
    if (Object.keys(errors).length || !amount || !from || !leaves) return focusError()
    const t: Tx = { id: uid(), date, type: 'transfer', amount: leaves, accountId: from.id, toAccountId: c.account.id, payee: `Pago de ${name}`, source: 'manual', createdAt: Date.now() }
    if (cross) t.toAmount = amount
    store.saveTx(t)
    const rest = c.left - amount
    toast(rest <= 0 ? (c.left > 0 ? 'Pago anotado: el corte queda cubierto' : 'Pago anotado') : `Pago anotado. Quedan ${money(rest)} del corte`, { action: { label: 'Deshacer', run: () => store.removeTx(t) } })
    onDone(t.id)
  }

  const after = from && leaves ? (bal.get(from.id) ?? 0) - leaves : null

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title="Pago de tarjeta"
      subtitle={`${name}${c.due && c.left > 0 ? (c.due < today ? ` · venció ${fmtOn(c.due, loc, today)}` : ` · vence ${fmtOn(c.due, loc, today)}`) : ''}`}
      footer={
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary min-w-[120px]" onClick={save}>
            Guardar pago
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="-mt-1 text-[14px] text-mute">Haz el pago en tu banco y anótalo aquí. No cuenta como gasto: ya contó cuando compraste.</p>
        {sides.length > 1 ? <Segmented label="Balance que pagas" value={c.account.id} onChange={pick} options={sideOptions(sides)} /> : null}
        <Field label="¿Cuánto pagas?" htmlFor={`${fid}-a`} error={err('amount')}>
          <AmountInput id={`${fid}-a`} value={amount} onChange={setAmount} currency={c.currency} large autoFocus ariaInvalid={!!err('amount')} />
        </Field>
        {quick.length > 1 ? (
          <div className="-mt-2 flex flex-wrap gap-2" role="group" aria-label="Montos rápidos">
            {quick.map((q) => (
              <button key={q.label} type="button" className="chip" aria-pressed={amount === q.cents} onClick={() => setAmount(q.cents)}>
                {q.label} · {money(q.cents)}
              </button>
            ))}
          </div>
        ) : null}
        {amount ? <PayOutcome c={c} amount={amount} date={date} money={money} /> : null}
        <Field
          label="¿De dónde sale?"
          htmlFor={`${fid}-f`}
          error={err('from')}
          hint={from && after !== null ? (after < 0 ? `Ahí tienes ${fmt(bal.get(from.id) ?? 0, { currency: from.currency })}: no alcanza.` : `Te quedarían ${fmt(after, { currency: from.currency })} ahí.`) : undefined}
        >
          <AccountSelect id={`${fid}-f`} value={fromId} onChange={setFromId} accounts={accounts} noneLabel="Elige una cuenta" ariaInvalid={!!err('from')} />
        </Field>
        {cross && from ? (
          <Field label={`¿Cuánto sale de ${from.name}?`} htmlFor={`${fid}-o`} error={err('out')} hint={auto && !out ? 'Calculado con tu tasa. Cámbialo por lo que te cobró el banco.' : undefined}>
            <AmountInput id={`${fid}-o`} value={leaves} onChange={setOut} currency={from.currency} ariaInvalid={!!err('out')} />
          </Field>
        ) : null}
        <Field label="Fecha" htmlFor={`${fid}-d`}>
          <input id={`${fid}-d`} type="date" className="input" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  )
}

/** What paying that much on that day does: the difference between the minimum and the whole statement, in money. */
function PayOutcome({ c, amount, date, money }: { c: CardState; amount: number; date: ISODate; money: (cents: number) => string }) {
  if (amount > c.debt) return <Outcome tone="info">Pagas {money(amount - c.debt)} de más: quedan a tu favor en la tarjeta.</Outcome>
  if (c.left <= 0) return <Outcome tone="pos">El último corte ya está cubierto. Esto adelanta el próximo.</Outcome>
  const rest = c.left - amount
  if (rest <= 0)
    return c.due && date > c.due ? (
      <Outcome tone="warn">Cubres todo el corte, pero después de la fecha: el próximo puede traer intereses o mora.</Outcome>
    ) : (
      <Outcome tone="pos">Cubres todo {c.cut ? 'el corte' : 'lo que debes'}: no pagas intereses.</Outcome>
    )
  if (amount < c.minLeft) return <Outcome tone="neg">No llega al mínimo: faltarían {money(c.minLeft - amount)}. El banco lo cuenta como atraso y cobra mora.</Outcome>
  const cost = interestAhead(c, amount, date)
  return (
    <Outcome tone="warn">
      Quedan {money(rest)} del corte, y eso genera intereses{cost > 0 ? `: cerca de ${money(cost)} en el próximo` : ''}.
    </Outcome>
  )
}

// --- what the bank says ------------------------------------------------------------------------------------------

type Fix = 'fees' | 'missing' | 'none'

export function StatementSheet({ account, onClose, onDone }: { account: Account } & Ends) {
  const { ctx } = useDerived()
  const data = useData()
  const sides = useSides(account)
  const [typed, setTyped] = useState<Record<string, { balance: number | null; min: number | null; fix: Fix }>>(() =>
    Object.fromEntries(sides.map((c) => [c.account.id, { balance: c.bank ? c.statement : null, min: c.bank ? (c.account.stmt?.min ?? null) : null, fix: 'none' as Fix }])),
  )
  const main = sides[0]
  const cut = main?.cut
  if (!main || !cut) return null

  const save = () => {
    const lists: { kind: 'accounts'; item: Account }[] = []
    const txs: Tx[] = []
    for (const c of sides) {
      const v = typed[c.account.id]
      if (!v) continue
      const item: Account = { ...c.account }
      if (v.balance === null && !v.min) delete item.stmt
      else item.stmt = { cut, balance: v.balance ?? c.counted, ...(v.min ? { min: v.min } : {}) }
      lists.push({ kind: 'accounts', item })
      const diff = v.balance === null ? 0 : v.balance - c.counted
      if (!diff || v.fix === 'none' || c.account.openingDate > cut) continue
      const t = { id: uid(), date: cut, accountId: c.account.id, source: 'manual' as const, createdAt: Date.now() }
      txs.push(
        v.fix === 'fees' && diff > 0
          ? { ...t, type: 'expense', amount: diff, payee: 'Intereses y cargos', ...(data.categories.some((x) => x.id === 'comisiones') ? { categoryId: 'comisiones' } : {}) }
          : { ...t, type: 'adjust', amount: -diff, payee: diff > 0 ? 'Compras sin anotar' : 'Ajuste con el estado de cuenta' },
      )
    }
    store.bulk({ lists, txs })
    toast('Estado de cuenta guardado', { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: txs, lists: sides.map((c) => ({ kind: 'accounts' as const, item: c.account })) }) } })
    onDone()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title="Lo que dice el banco"
      subtitle={`${main.account.name} · cortó el ${fmtDay(cut, ctx.s.locale)}`}
      footer={
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary min-w-[120px]" onClick={save}>
            Guardar
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        <p className="-mt-1 text-[14px] text-mute">Copia estos números de tu estado de cuenta. Para este corte mandan sobre los calculados.</p>
        {sides.map((c) => (
          <StatementFields key={c.account.id} c={c} dual={sides.length > 1} v={typed[c.account.id] ?? { balance: null, min: null, fix: 'none' }} set={(p) => setTyped((all) => ({ ...all, [c.account.id]: { ...(all[c.account.id] ?? { balance: null, min: null, fix: 'none' as Fix }), ...p } }))} />
        ))}
      </div>
    </Sheet>
  )
}

function StatementFields({ c, dual, v, set }: { c: CardState; dual: boolean; v: { balance: number | null; min: number | null; fix: Fix }; set: (p: Partial<{ balance: number | null; min: number | null; fix: Fix }>) => void }) {
  const fid = useId()
  const fmt = useMoney()
  const money = (cents: number) => fmt(cents, { currency: c.currency })
  // Movements before the card was added here do not count, so there is nothing to correct in them.
  const mine = !!c.cut && c.account.openingDate <= c.cut
  const diff = v.balance === null ? 0 : v.balance - c.counted
  return (
    <fieldset>
      <legend className={dual ? 'mb-3 font-semibold' : 'sr-only'}>En {currencyWord(c.currency)}</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Balance al corte" htmlFor={`${fid}-b`} hint={mine ? `Tus movimientos suman ${money(c.counted)}.` : 'Lo que te faltaba por pagar al agregarla.'}>
          <AmountInput id={`${fid}-b`} value={v.balance} onChange={(balance) => set({ balance })} currency={c.currency} />
        </Field>
        <Field label="Pago mínimo" htmlFor={`${fid}-m`} hint={c.minFrom === 'bank' ? undefined : `Calculamos cerca de ${money(c.min)}.`}>
          <AmountInput id={`${fid}-m`} value={v.min} onChange={(min) => set({ min })} currency={c.currency} />
        </Field>
      </div>
      {mine && diff ? (
        <div className="mt-3 rounded-[16px] bg-raised p-4">
          <p className="text-[14px]">
            El banco dice <strong className="font-semibold">{money(Math.abs(diff))}</strong> {diff > 0 ? 'más' : 'menos'} que tus movimientos. {diff > 0 ? '¿Qué es?' : '¿Lo corregimos?'}
          </p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Qué hacer con la diferencia">
            {(diff > 0
              ? ([
                  ['fees', 'Intereses o cargos'],
                  ['missing', 'Compras sin anotar'],
                  ['none', 'No sé'],
                ] as [Fix, string][])
              : ([
                  ['missing', 'Corregir mi deuda'],
                  ['none', 'Dejarlo así'],
                ] as [Fix, string][])
            ).map(([k, label]) => (
              <button key={k} type="button" className="chip bg-surface" aria-pressed={v.fix === k} onClick={() => set({ fix: k })}>
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </fieldset>
  )
}
