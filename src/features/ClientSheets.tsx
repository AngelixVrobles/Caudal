import { useEffect, useId, useState } from 'react'
import { BellRing, Check, CircleCheck, Pencil, Trash2 } from 'lucide-react'
import type { Client, FeeFreq, Receivable, Tx } from '../data/types'
import { store, useData } from '../data/store'
import { openSheet, useDerived, useUI } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { AmountInput, Field, RateField, Toggle } from '../ui/Field'
import { AccountSelect, CategorySelect } from '../ui/pickers'
import { Avatar, Meter } from '../ui/bits'
import { Money, useMoney } from '../ui/Money'
import { focusError } from '../ui/focus'
import { toast } from '../ui/toast'
import { FREQ_LABEL } from '../data/defaults'
import { addMonths, diffDays, fmtDay, fmtMonth, fmtOn, monthKey, type ISODate } from '../lib/dates'
import { CURRENCIES, parseRate } from '../lib/money'
import { phoneOk } from '../lib/phone'
import { norm, uid } from '../lib/text'
import {
  changeClient, clientFrom, clientsNamed, comingFees, coversTo, dayFrom, FEE_FREQS, feeAccount, feeAccounts, feeCandidates, feeName, feeQueue, feesOf, feesPaid, feeState, feeWords, isFresh, leftIn, notedFee, openFees, owedFees,
  paidUntil, pauseClient, payFees, payWith, resumeClient, sameFee, skipFee, withCharges,
} from '../engine/clients'
import { isOpen, isOwed, knownPeople, leftOf, paidOf, undoOf, unpriced } from '../engine/owed'
import { defaultAccount, guessCategory } from '../engine/parse'
import { countWord, FeeBadge, FeeMoney, perWord, savePaid } from './ClientBits'
import type { Ends } from './forms'
import { OwedPaySheet, OwedSheet } from './OwedSheets'

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)
const GRACE = [0, 3, 5, 7, 10, 15, 30]

const listed = (kind: 'clients' | 'receivables') => (item: Client | Receivable) => ({ kind, item })

// --- the client ------------------------------------------------------------------------------------

export function ClientSheet({ client, draft, onClose, onDone }: { client?: Client; draft?: Partial<Client> } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const s = ctx.s
  const loc = s.locale
  const money = useMoney()
  const fid = useId()
  const src = client ?? draft ?? {}
  const [name, setName] = useState(src.name ?? '')
  const [concept, setConcept] = useState(src.concept ?? '')
  const [amount, setAmount] = useState<number | null>(src.amount ?? null)
  const [currency, setCurrency] = useState(src.currency ?? s.baseCurrency)
  const [rate, setRate] = useState('')
  const [freq, setFreq] = useState<FeeFreq>(src.freq ?? 'monthly')
  const [day, setDay] = useState(src.day ?? 1)
  // The month of the first charge, once chosen: until then, the next time that day comes.
  const [month, setMonth] = useState(src.since ? monthKey(src.since) : '')
  const [phone, setPhone] = useState(src.phone ?? '')
  const [catTouched, setCatTouched] = useState(!!src.categoryId)
  const [categoryId, setCategoryId] = useState<string | undefined>(src.categoryId)
  const [graceDays, setGraceDays] = useState(src.graceDays ?? 0)
  const [note, setNote] = useState(src.note ?? '')
  const rs = data.receivables
  const fresh = !client || isFresh(rs, client.id)
  const [pending, setPending] = useState(fresh)
  const [dropTwin, setDropTwin] = useState(true)
  const [tried, setTried] = useState(false)

  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40)
  const needsRate = currency !== s.baseCurrency && !s.rates[currency]
  const rateN = parseRate(rate)
  const settings = needsRate && rateN ? { ...s, rates: { ...s.rates, [currency]: rateN } } : s
  const next = dayFrom(day, today)
  const since = month ? addMonths(`${month}-01`, 0, day) : next
  const guessed = !catTouched && concept.trim() ? guessCategory(data, concept, 'income').id : undefined
  const lastCat = data.clients.reduce<Client | undefined>((a, c) => (c.categoryId && !(a && a.createdAt > c.createdAt) ? c : a), undefined)?.categoryId
  const other = data.categories.find((c) => c.id === 'otros_ingresos' && !c.archived)?.id ?? data.categories.find((c) => c.kind === 'income' && !c.archived)?.id
  const cat = catTouched ? categoryId : (guessed ?? lastCat ?? other)

  const errors: Record<string, string> = {}
  if (!clean) errors.name = 'Escribe el nombre del cliente.'
  if (!amount || amount <= 0) errors.amount = 'Escribe cuánto le cobras.'
  if (needsRate && !rateN) errors.rate = `Escribe a cómo está el ${currency}.`
  if (phone.trim() && !phoneOk(phone)) errors.phone = 'Al número le faltan dígitos. Complétalo o déjalo vacío.'
  const err = (k: string) => (tried ? errors[k] : undefined)

  const made: Client = {
    id: client?.id ?? 'nuevo',
    name: clean,
    concept: concept.trim().slice(0, 60),
    amount: amount ?? 0,
    freq,
    day,
    // New terms count from the next charge: the day it falls on moves with them.
    since: fresh ? since : addMonths(client.since, 0, day),
    active: client?.active ?? true,
    createdAt: client?.createdAt ?? 0,
  }
  if (currency !== s.baseCurrency) made.currency = currency
  if (graceDays) made.graceDays = graceDays
  if (phone.trim()) made.phone = phone.trim().slice(0, 24)
  if (cat) made.categoryId = cat
  if (note.trim()) made.note = note.trim().slice(0, 200)

  // What starting on that month leaves to collect already.
  const behind = fresh && made.active ? withCharges([], [made], settings, today) : []
  const twin = client ? undefined : data.recurring.find((r) => r.active && r.type === 'income' && clean && norm(r.name) === norm(clean))
  const same = clientsNamed(data.clients, clean).find((c) => c.id !== client?.id)
  const change = client && amount ? changeClient(rs, settings, client, made, today, pending) : undefined
  const newFee = !!client && !!amount && !sameFee(client, made)
  const openOnes = client ? openFees(rs, client.id, today) : []
  const newTerms = !!client && !fresh && client.active && !!change && (newFee || client.day !== day || client.freq !== freq)

  const save = (another: boolean) => {
    setTried(true)
    if (Object.keys(errors).length || !amount) return focusError()
    const rates = settings === s ? {} : { settings }
    if (!client) {
      const c: Client = { ...made, id: uid(), createdAt: Date.now() }
      const gone = twin && dropTwin ? [twin] : []
      store.bulk({ lists: [{ kind: 'clients', item: c }], removes: gone.map((r) => ({ kind: 'recurring' as const, id: r.id })), ...rates })
      const text = behind.length ? `${c.name} te debe ${feeWords(behind)}` : `${c.name}: primer cobro ${fmtOn(since, loc, today)}`
      toast(text, {
        action: { label: 'Deshacer', run: () => store.bulk({ removes: [{ kind: 'clients', id: c.id }], lists: gone.map((r) => ({ kind: 'recurring' as const, item: r })) }) },
      })
      onDone(c.id)
      // The next one is usually the same service: only what changes is left empty.
      if (another) openSheet({ kind: 'client', draft: { concept: c.concept, freq, day, ...(c.currency ? { currency: c.currency } : {}), ...(cat ? { categoryId: cat } : {}), ...(graceDays ? { graceDays } : {}) } })
      return
    }
    if (!change) return
    // What they already paid follows a new name or category, unless you had moved it yourself.
    const paidTxs = new Set(feesOf(rs, client.id).flatMap((r) => r.payments.map((p) => p.txId)))
    const txs: Tx[] = data.txs.flatMap((t) => {
      if (!paidTxs.has(t.id)) return []
      const u: Tx = { ...t, ...(t.payee === client.name ? { payee: clean } : {}), ...(t.categoryId === client.categoryId && cat ? { categoryId: cat } : {}) }
      return u.payee !== t.payee || u.categoryId !== t.categoryId ? [u] : []
    })
    store.bulk({ txs, lists: [listed('clients')(change.client), ...change.charges.map(listed('receivables'))], ...rates })
    toast('Cambios guardados')
    onDone(client.id)
  }

  const pause = () => {
    if (!client) return
    const out = client.active ? pauseClient(rs, client) : { client: resumeClient(rs, client, today), charges: [] }
    store.bulk({ lists: [listed('clients')(out.client), ...out.charges.map(listed('receivables'))] })
    toast(client.active ? `Cobros de ${client.name} en pausa` : `${client.name}: próximo cobro ${fmtOn(out.client.since, loc, today)}`, {
      action: { label: 'Deshacer', run: () => store.bulk({ lists: [{ kind: 'clients', item: client }], removes: out.charges.map((r) => ({ kind: 'receivables' as const, id: r.id })) }) },
    })
    onDone(client.id)
  }

  const del = () => {
    if (!client) return
    const fees = feesOf(rs, client.id)
    const stored = fees.filter((r) => !r.virtual)
    const owed = fees.reduce((n, r) => (isOwed(r, today) ? n + leftOf(r) : n), 0)
    store.bulk({ removes: [{ kind: 'clients', id: client.id }, ...stored.map((r) => ({ kind: 'receivables' as const, id: r.id }))] })
    toast(owed ? `Cliente eliminado, con los ${money(owed)} que debía` : 'Cliente eliminado. Lo que te pagó sigue en tus ingresos', {
      action: { label: 'Deshacer', run: () => store.bulk({ lists: [{ kind: 'clients', item: client }, ...stored.map((item) => ({ kind: 'receivables' as const, item }))] }) },
    })
    onDone()
  }

  const months = Array.from({ length: 25 }, (_, i) => monthKey(addMonths(`${monthKey(today)}-01`, i - 12)))
  const first = month || monthKey(next)
  if (!months.includes(first)) months.push(first)
  months.sort()
  const concepts = [...new Map(data.clients.filter((c) => c.concept).map((c) => [norm(c.concept), c.concept])).values()]
  const people = knownPeople(rs).filter((p) => !data.clients.some((c) => norm(c.name) === norm(p)))

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={client ? 'Editar cliente' : 'Nuevo cliente'}
      footer={
        <div className="flex items-center gap-2">
          {client ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={pause}>
                {client.active ? 'Pausar cobros' : 'Volver a cobrar'}
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={del} aria-label={`Eliminar a ${client.name}`}>
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm -ml-2" onClick={() => save(true)}>
              Guardar y agregar otro
            </button>
          )}
          <button type="button" className="btn btn-primary ml-auto min-w-[110px]" onClick={() => save(false)}>
            Guardar
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Nombre" htmlFor={`${fid}-n`} error={err('name')} hint={same ? `Ya le cobras a ${same.name}${same.concept ? ` por ${same.concept}` : ''}. Guarda otro si le cobras algo más.` : undefined}>
          <input id={`${fid}-n`} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Colmado La Fe" maxLength={40} autoComplete="off" list={people.length ? `${fid}-nl` : undefined} data-autofocus={!client ? '' : undefined} aria-invalid={!!err('name') || undefined} />
          {people.length ? (
            <datalist id={`${fid}-nl`}>
              {people.map((p) => (
                <option key={norm(p)} value={p} />
              ))}
            </datalist>
          ) : null}
        </Field>
        {twin ? (
          <div className="rounded-[16px] bg-sunken px-3.5 py-1.5">
            <Toggle checked={dropTwin} onChange={setDropTwin} label={`Quitar «${twin.name}» de Recurrentes`} description="Ya lo tienes ahí como ingreso fijo: así no se cuenta dos veces." />
          </div>
        ) : null}
        <Field label="¿Qué le cobras? (opcional)" htmlFor={`${fid}-c`}>
          <input id={`${fid}-c`} className="input" value={concept} onChange={(e) => setConcept(e.target.value)} placeholder="Ej. Página web, mantenimiento, clases" maxLength={60} autoComplete="off" list={concepts.length ? `${fid}-cl` : undefined} />
          {concepts.length ? (
            <datalist id={`${fid}-cl`}>
              {concepts.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          ) : null}
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_112px] gap-3">
          <Field label="¿Cuánto?" htmlFor={`${fid}-a`} error={err('amount')}>
            <AmountInput id={`${fid}-a`} value={amount} onChange={setAmount} currency={currency} ariaInvalid={!!err('amount')} />
          </Field>
          <Field label="Moneda" htmlFor={`${fid}-cur`}>
            <select id={`${fid}-cur`} className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code} aria-label={c.name}>
                  {c.code}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {needsRate ? <RateField id={`${fid}-r`} code={currency} value={rate} onChange={setRate} error={err('rate')} /> : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="¿Cada cuánto?" htmlFor={`${fid}-f`}>
            <select id={`${fid}-f`} className="input" value={freq} onChange={(e) => setFreq(e.target.value as FeeFreq)}>
              {FEE_FREQS.map((f) => (
                <option key={f} value={f}>
                  {FREQ_LABEL[f]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Día de cobro" htmlFor={`${fid}-d`}>
            <select id={`${fid}-d`} className="input" value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {d === 31 ? 'Fin de mes' : `El ${d}`}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {newFee && openOnes.length && client.active ? (
          <Toggle
            checked={pending}
            onChange={setPending}
            label="Cambiar también lo que debe"
            description={`Está sin pagar ${feeWords(openOnes)}. ${pending ? `Pasa a ${money(made.amount, { currency })} cada ${freq === 'monthly' ? 'mes' : 'cuota'}.` : 'Se queda como estaba.'}`}
          />
        ) : null}
        {fresh ? (
          <Field
            label="Primer mes por cobrar"
            htmlFor={`${fid}-m`}
            hint={
              behind.length ? (
                <span className="font-medium text-warn">
                  Te debe ya {feeWords(behind)}
                  {amount ? `: ${money(amount * behind.length, { currency })}` : ''}.
                </span>
              ) : (
                `Su primer cobro es ${fmtOn(since, loc, today)}. Si te debe meses de antes, elige el más viejo.`
              )
            }
          >
            <select id={`${fid}-m`} className="input" value={first} onChange={(e) => setMonth(e.target.value)}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {fmtMonth(`${m}-01`, loc)}
                </option>
              ))}
            </select>
          </Field>
        ) : newTerms ? (
          <p className="-mt-1 text-sm text-mute">Lo nuevo empieza con el cobro del {fmtDay(change.client.since, loc)}. Lo que ya pagó no cambia.</p>
        ) : null}
        <Field label="WhatsApp (opcional)" htmlFor={`${fid}-p`} error={err('phone')} hint="Para mandarle el recordatorio con el mensaje ya escrito.">
          <input id={`${fid}-p`} type="tel" inputMode="tel" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Ej. 809 555 0123" maxLength={24} autoComplete="off" aria-invalid={!!err('phone') || undefined} />
        </Field>
        <Field label="Cuando te pague, entra en" htmlFor={`${fid}-cat`} hint={guessed ? 'Elegida por lo que escribiste.' : undefined}>
          <CategorySelect
            id={`${fid}-cat`}
            value={cat}
            onChange={(v) => {
              setCatTouched(true)
              setCategoryId(v)
            }}
            categories={data.categories}
            kind="income"
          />
        </Field>
        <Field label="Plazo para pagar" htmlFor={`${fid}-g`} hint={graceDays ? `Cuenta como atrasado después de ${graceDays} días.` : undefined}>
          <select id={`${fid}-g`} className="input" value={graceDays} onChange={(e) => setGraceDays(Number(e.target.value))}>
            {(GRACE.includes(graceDays) ? GRACE : [...GRACE, graceDays].sort((a, b) => a - b)).map((d) => (
              <option key={d} value={d}>
                {d ? `${d} días después del cobro` : 'El mismo día del cobro'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Nota (opcional)" htmlFor={`${fid}-note`}>
          <input id={`${fid}-note`} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoComplete="off" />
        </Field>
      </div>
    </Sheet>
  )
}

// --- a client at a glance ----------------------------------------------------------------------------

export function ClientViewSheet({ clientId, onClose, onDone }: { clientId: string } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const s = ctx.s
  const loc = s.locale
  const [all, setAll] = useState(false)
  const c = data.clients.find((x) => x.id === clientId)
  // Deleted here or on another device: there is nothing left to show.
  useEffect(() => {
    if (!c) onClose()
  }, [c, onClose])
  if (!c) return null
  const fees = feesOf(data.receivables, c.id)
  const owed = fees.filter((r) => isOwed(r, today))
  const left = owed.reduce((n, r) => n + leftOf(r), 0)
  const next = comingFees(c, data.receivables, s, today, 1)[0]
  const until = paidUntil(c, data.receivables, today)
  const history = [...fees].reverse()
  const total = fees.reduce((n, r) => n + paidOf(r), 0)
  const near = !!next && diffDays(next.date, today) <= 10
  const edit = () => openSheet({ kind: 'client', client: c })
  return (
    <Sheet
      open
      onClose={onClose}
      title={c.name}
      subtitle={c.concept || undefined}
      footer={
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost btn-sm -ml-2" onClick={edit}>
            <Pencil size={15} aria-hidden="true" /> Editar
          </button>
          {owed.length || (near && isOpen(next)) ? (
            <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'owedNote', person: c.name, clientId: c.id })}>
              <BellRing size={15} aria-hidden="true" /> Recordarle
            </button>
          ) : null}
          {c.active || owed.length ? (
            <button type="button" className="btn btn-primary btn-sm ml-auto min-h-[44px]" onClick={() => openSheet({ kind: 'feePay', clientId: c.id })}>
              Registrar pago
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm ml-auto min-h-[44px]"
              onClick={() => {
                const back = resumeClient(data.receivables, c, today)
                store.upsert('clients', back)
                toast(`${c.name}: próximo cobro ${fmtOn(back.since, loc, today)}`, { action: { label: 'Deshacer', run: () => store.upsert('clients', c) } })
                onDone(c.id)
              }}
            >
              Volver a cobrar
            </button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="rounded-[16px] bg-raised p-4">
          {left ? (
            <>
              <p className="text-sm text-mute">Te debe</p>
              <Money cents={left} className="display mt-1 block text-[30px]" />
              <p className="mt-1.5 text-[15px]">
                {countWord(c.freq, owed.length)}: {feeWords(owed)}
              </p>
            </>
          ) : (
            <p className="flex items-center gap-2 font-semibold">
              <CircleCheck size={20} className="shrink-0 text-pos" aria-hidden="true" />
              {until ? `Pagado hasta ${coversTo(c.freq, until.date, today)}` : c.active ? 'Al día' : 'No te debe nada'}
            </p>
          )}
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-divider pt-3 text-sm">
            <div>
              <dt className="text-mute">Mensualidad</dt>
              <dd className="mt-0.5 font-semibold">
                <Money cents={c.amount} currency={c.currency} /> {perWord(c.freq)}
              </dd>
            </div>
            <div>
              <dt className="text-mute">{c.active ? 'Próximo cobro' : 'Cobros'}</dt>
              <dd className="mt-0.5 font-semibold">{!c.active ? 'En pausa' : next ? fmtDay(next.date, loc) : 'Sin fecha'}</dd>
            </div>
            <div>
              <dt className="text-mute">Te ha pagado</dt>
              <dd className="mt-0.5 font-semibold">
                <Money cents={total} />
              </dd>
            </div>
            <div>
              <dt className="text-mute">Entra en</dt>
              <dd className="mt-0.5 font-semibold [overflow-wrap:anywhere]">{ctx.cat.get(c.categoryId ?? '')?.name ?? 'Ingresos'}</dd>
            </div>
          </dl>
          {c.note ? <p className="mt-3 border-t border-divider pt-3 text-sm text-mute [overflow-wrap:anywhere]">{c.note}</p> : null}
        </div>
        <section aria-labelledby={`${clientId}-h`}>
          <h3 id={`${clientId}-h`} className="mb-1 text-[17px]">
            Cobros
          </h3>
          {history.length ? (
            <>
              <ul className="divide-y divide-divider">
                {(all ? history : history.slice(0, 8)).map((r) => (
                  <li key={r.id}>
                    <button type="button" className="row-btn py-2.5" onClick={() => openSheet({ kind: 'owed', owed: r })}>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{feeName(r)}</span>
                        <span className="mt-1 block">
                          <FeeBadge r={r} />
                        </span>
                      </span>
                      <span className="text-right">
                        <FeeMoney r={r} className="block font-semibold" />
                        {isOpen(r) && paidOf(r) ? (
                          <span className="block text-[13px] text-mute">
                            faltan <FeeMoney r={r} left />
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {history.length > 8 ? (
                <button type="button" className="link mt-2 text-sm" aria-expanded={all} onClick={() => setAll(!all)}>
                  {all ? 'Ver menos' : `Ver los ${history.length} cobros`}
                </button>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-mute">{next ? `El primero es ${fmtOn(next.date, loc, today)}. Aparece aquí ese día, o antes si te paga por adelantado.` : 'Todavía no hay cobros.'}</p>
          )}
        </section>
      </div>
    </Sheet>
  )
}

// --- a payment -----------------------------------------------------------------------------------------

const COUNTS: Record<FeeFreq, number[]> = { monthly: [1, 2, 3, 6, 12], bimonthly: [1, 2, 3, 6], quarterly: [1, 2, 4], semiannual: [1, 2], yearly: [1, 2] }

/** `feeId`: the payment is for that charge first, and not for the oldest. */
export function FeePaySheet(p: { clientId: string; feeId?: string } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const c = data.clients.find((x) => x.id === p.clientId)
  const { onClose } = p
  useEffect(() => {
    if (!c) onClose()
  }, [c, onClose])
  if (!c) return null
  const all = feeQueue(c, data.receivables, ctx.s, today)
  const first = all.find((r) => r.id === p.feeId)
  const owed = owedFees(data.receivables, c.id, today)
  return <PayForm {...p} c={c} queue={first ? [first, ...all.filter((r) => r !== first)] : all} owed={owed} start={first ? 1 : owed.length || 1} />
}

function PayForm({ c, queue, owed, start, onClose, onDone }: { c: Client; queue: Receivable[]; owed: Receivable[]; start: number } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const s = ctx.s
  const money = useMoney()
  const fid = useId()
  const accounts = feeAccounts(data, s)
  const [accountId, setAccountId] = useState<string | undefined>(() => {
    const known = feeAccount(data, s, c)?.id
    if (known) return known
    const usual = defaultAccount({ ...data, accounts }, today, 'income')
    const same = accounts.filter((a) => a.currency === (c.currency ?? s.baseCurrency))
    return same.find((a) => a.id === usual)?.id ?? same[0]?.id ?? usual
  })
  const [count, setCount] = useState(start)
  // Typed by hand; until then it is what those months come to.
  const [typed, setTyped] = useState<number | null | undefined>(undefined)
  const [date, setDate] = useState<ISODate>(today)
  const [tried, setTried] = useState(false)
  const acc = data.accounts.find((a) => a.id === accountId)
  const cur = acc?.currency ?? c.currency ?? s.baseCurrency
  const sum = (n: number) => queue.slice(0, n).reduce((v, r) => v + leftIn(r, cur, s), 0)
  const amount = typed === undefined ? sum(count) || null : typed
  const counts = [...new Set([...COUNTS[c.freq], owed.length])].filter((n) => n > 0 && n <= queue.length).sort((a, b) => a - b)
  const paid = amount && amount > 0 && acc ? payFees(data, s, queue, { amount, accountId: acc.id, date }) : undefined
  // Written down by hand before: it is this payment, and saving another one would count it twice.
  const noted = queue[0] && notedFee(data, s, c, queue[0], today)
  const before = owed.reduce((n, r) => n + leftOf(r), 0)
  const after = paid ? owed.reduce((n, r) => n + leftOf(paid.debts.find((x) => x.id === r.id) ?? r), 0) : before

  const errors: Record<string, string> = {}
  const noRate = unpriced(data, s, accountId) ?? (c.currency && !s.rates[c.currency] ? c.currency : undefined)
  if (!amount || amount <= 0) errors.amount = 'Escribe cuánto te pagó.'
  else if (paid && paid.rest > 0) errors.amount = before ? `Te debe ${money(before)}. Lo demás anótalo como un ingreso.` : 'No tiene cobros pendientes. Anótalo como un ingreso.'
  if (!acc) errors.account = 'Elige dónde lo recibiste.'
  else if (noRate) errors.account = `Falta poner en Ajustes a cómo está el ${noRate}.`
  const err = (k: string) => (tried ? errors[k] : undefined)

  const save = () => {
    setTried(true)
    if (Object.keys(errors).length || !paid) return focusError()
    const whole = paid.debts.filter((r) => !isOpen(r))
    const part = paid.debts.find(isOpen)
    savePaid(
      queue,
      paid,
      whole.length ? `¡Listo! ${c.name} pagó ${feeWords(whole)}${part ? ` y abonó a ${feeWords([part])}` : ''}` : part ? `Pago anotado. A ${c.name} le faltan ${money(leftOf(part))} de ${feeWords([part])}` : 'Pago anotado',
    )
    onDone(c.id)
  }

  const join = () => {
    if (!noted) return
    savePaid(queue, { debts: [payWith(data, s, queue[0], noted)], txs: [], rest: 0 }, `¡Listo! ${c.name} pagó ${feeWords([queue[0]])}, y no se cuenta dos veces`)
    onDone(c.id)
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title="Registrar pago"
      subtitle={`${c.name}${c.concept ? ` · ${c.concept}` : ''}`}
      footer={
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary min-w-[120px]" onClick={save}>
            Guardar pago
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-3 rounded-[16px] bg-raised p-4">
          {before ? (
            <>
              <span className="text-sm text-mute">Te debe {feeWords(owed)}</span>
              <Money cents={before} className="text-[20px] font-semibold" />
            </>
          ) : (
            <span className="text-sm text-mute">
              Está al día.{queue[0] ? ` Su próximo cobro es ${fmtOn(queue[0].date, s.locale, today)}: si te paga hoy, queda por adelantado.` : ''}
            </span>
          )}
        </div>
        {noted ? (
          <div className="flex items-center gap-3 rounded-[16px] bg-sunken py-3 pr-3 pl-4 text-sm">
            <p className="min-w-0 flex-1">
              Ya anotaste un ingreso de {noted.payee} por <Money cents={noted.amount} currency={ctx.acc.get(noted.accountId)?.currency} className="font-semibold" /> {fmtOn(noted.date, s.locale, today)}. ¿Es el pago de {feeWords([queue[0]])}?
            </p>
            <button type="button" className="btn btn-soft btn-sm shrink-0" onClick={join}>
              Sí, es ese
            </button>
          </div>
        ) : null}
        {counts.length > 1 ? (
          <div>
            <p id={`${fid}-n`} className="label">
              ¿Qué te pagó?
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${fid}-n`}>
              {counts.map((n) => (
                <button
                  key={n}
                  type="button"
                  className="chip"
                  aria-pressed={amount === sum(n)}
                  onClick={() => {
                    setCount(n)
                    setTyped(undefined)
                  }}
                >
                  {countWord(c.freq, n)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <Field
          label="Monto"
          htmlFor={`${fid}-a`}
          error={err('amount')}
          hint={
            paid?.debts.length && !paid.rest ? (
              <span className="text-[14px] text-ink" aria-live="polite">
                {feesPaid(paid.debts)}
                {after ? `. Le quedan ${money(after)} por pagar.` : before ? ' y queda al día.' : '.'}
              </span>
            ) : undefined
          }
        >
          <AmountInput id={`${fid}-a`} value={amount} onChange={setTyped} currency={cur} large autoFocus ariaInvalid={!!err('amount')} />
        </Field>
        <Field label="¿Dónde lo recibiste?" htmlFor={`${fid}-acc`} error={err('account')}>
          <AccountSelect
            id={`${fid}-acc`}
            value={accountId}
            onChange={(id) => {
              // An amount typed in pesos says nothing in dollars.
              if ((data.accounts.find((a) => a.id === id)?.currency ?? cur) !== cur) setTyped(undefined)
              setAccountId(id)
            }}
            accounts={accounts}
            noneLabel="Elige una cuenta"
          />
        </Field>
        <Field label="Fecha" htmlFor={`${fid}-d`}>
          <input id={`${fid}-d`} type="date" className="input" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  )
}

/** A payment of a client's month, or of an ordinary debt once that client is gone. */
export function FeeOrDebtPaySheet({ owed, ...ends }: { owed: Receivable } & Ends) {
  const { clients } = useData()
  const c = clients.find((x) => x.id === owed.clientId)
  return c ? <FeePaySheet clientId={c.id} feeId={owed.id} {...ends} /> : <OwedPaySheet owed={owed} {...ends} />
}

// --- one month ---------------------------------------------------------------------------------------------

/** One charge of a client, or an ordinary debt once that client is gone. */
export function FeeOrDebtSheet({ owed, ...ends }: { owed: Receivable } & Ends) {
  const data = useData()
  const c = data.clients.find((x) => x.id === owed.clientId)
  const r = data.receivables.find((x) => x.id === owed.id) ?? owed
  return c ? <MonthSheet c={c} r={r} {...ends} /> : <OwedSheet owed={r} {...ends} />
}

function MonthSheet({ c, r, onClose }: { c: Client; r: Receivable } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const s = ctx.s
  const loc = s.locale
  const money = useMoney()
  const fid = useId()
  const { sheets } = useUI()
  const st = feeState(r, today)
  const paid = paidOf(r)
  const open = isOpen(r)
  const currency = r.fee?.currency ?? s.baseCurrency
  const [other, setOther] = useState<number | null | undefined>(undefined)
  const seen = sheets.some((w) => w.sheet.kind === 'clientView' && w.sheet.clientId === c.id)
  const what = feeWords([r])
  const unit = c.freq === 'monthly' ? 'este mes' : 'esta cuota'

  const write = (after: Receivable, text: string) => {
    store.upsert('receivables', after)
    toast(text, { action: { label: 'Deshacer', run: () => store.bulk(undoOf([r], [after])) } })
  }
  const toggle = () => {
    const after = skipFee(r, today)
    write(after, open ? `A ${c.name} no le cobras ${paid ? `lo que falta de ${what}` : what}` : `${c.name} te debe ${what} otra vez`)
  }
  const paidIn = r.fee ? r.fee.cents - leftIn(r, currency, s) : paid
  const otherErr = other === undefined ? undefined : !other || other <= 0 ? 'Escribe el monto.' : other < paidIn ? `Ya te pagó ${money(paidIn, { currency })}: no puede ser menos.` : undefined
  const saveOther = () => {
    if (!other || otherErr) return focusError()
    const after: Receivable = { ...r, amount: r.fee ? Math.round((r.amount * other) / r.fee.cents) : other }
    if (r.fee) after.fee = { ...r.fee, cents: other }
    delete after.virtual
    if (paidOf(after) >= after.amount) after.closedAt = r.payments.reduce((d, p) => (p.date > d ? p.date : d), r.date)
    write(after, `${feeName(r)}: ahora son ${money(other, { currency })}`)
    setOther(undefined)
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={feeName(r)}
      subtitle={`${c.name}${c.concept ? ` · ${c.concept}` : ''}`}
      footer={
        open || st === 'skipped' ? (
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-ghost btn-sm -ml-2" onClick={toggle}>
              {!open ? 'Cobrarle de nuevo' : paid ? 'Perdonar lo que falta' : `No cobrar ${unit}`}
            </button>
            {open ? (
              <button type="button" className="btn btn-primary btn-sm ml-auto min-h-[44px]" onClick={() => openSheet({ kind: 'feePay', clientId: c.id, feeId: r.id })}>
                Registrar pago
              </button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-[16px] bg-raised p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <FeeMoney r={r} className="display text-[30px]" />
            <FeeBadge r={r} />
          </div>
          {paid && open ? (
            <div className="mt-3">
              <Meter value={paid} max={r.amount} tone="pos" label={`Pagado ${Math.round((paid / r.amount) * 100)} por ciento`} />
              <p className="mt-1.5 text-[13px] text-mute">
                Faltan <FeeMoney r={r} left />
              </p>
            </div>
          ) : null}
          <p className="mt-2 text-sm text-mute">
            {r.date < today || st === 'skipped' ? 'Le tocaba' : 'Le toca'} {fmtOn(r.date, loc, today)}
            {r.due && r.due !== r.date ? `, con plazo hasta ${fmtOn(r.due, loc, today)}` : ''}
            {r.forgiven && paid ? (
              <>
                {' · '}sin cobrar <Money cents={r.forgiven} />
              </>
            ) : null}
          </p>
        </div>
        {r.payments.length ? (
          <section aria-labelledby={`${fid}-p`}>
            <h3 id={`${fid}-p`} className="mb-1 text-[17px]">
              {r.payments.length === 1 ? 'Pago' : 'Pagos'}
            </h3>
            <ul className="divide-y divide-divider">
              {[...r.payments]
                .sort((a, b) => (a.date < b.date ? 1 : -1))
                .map((p) => {
                  const tx = data.txs.find((t) => t.id === p.txId)
                  const where = ctx.acc.get(p.accountId ?? '')
                  const body = (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{where?.name ?? 'Sin cuenta'}</span>
                        <span className="block text-[13px] text-mute">{fmtDay(p.date, loc)}</span>
                      </span>
                      <Money cents={tx?.amount ?? p.amount} currency={tx ? where?.currency : undefined} className="font-semibold text-pos" />
                    </>
                  )
                  return (
                    <li key={p.id}>
                      {tx ? (
                        <button type="button" className="row-btn py-2.5" onClick={() => openSheet({ kind: 'tx', tx })} aria-label={`Editar el pago del ${fmtDay(p.date, loc)}`}>
                          {body}
                        </button>
                      ) : (
                        <div className="flex items-center gap-3 py-2.5">{body}</div>
                      )}
                    </li>
                  )
                })}
            </ul>
          </section>
        ) : null}
        {other !== undefined ? (
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <Field label={`¿Cuánto le cobras ${unit}?`} htmlFor={`${fid}-o`} error={other === null ? undefined : otherErr}>
                <AmountInput id={`${fid}-o`} value={other} onChange={setOther} currency={currency} autoFocus ariaInvalid={other !== null && !!otherErr} />
              </Field>
            </div>
            <button type="button" className="btn btn-soft mt-[27px] min-h-[48px]" onClick={saveOther}>
              Cambiar
            </button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-x-5 gap-y-3">
          {open && other === undefined ? (
            <button type="button" className="link text-sm" onClick={() => setOther(r.fee?.cents ?? r.amount)}>
              Cobrarle otro monto {unit}
            </button>
          ) : null}
          {!seen ? (
            <button type="button" className="link text-sm" onClick={() => openSheet({ kind: 'clientView', clientId: c.id })}>
              Ver todo lo de {c.name}
            </button>
          ) : null}
        </div>
      </div>
    </Sheet>
  )
}

// --- the ones you had in Recurrentes ----------------------------------------------------------------------------

export function FeesImportSheet({ onClose, onDone }: Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const s = ctx.s
  const fid = useId()
  const list = feeCandidates(data)
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const chosen = list.filter((r) => !off.has(r.id))
  const flip = (id: string) => {
    const next = new Set(off)
    if (!next.delete(id)) next.add(id)
    setOff(next)
  }
  const bring = () => {
    if (!chosen.length) return
    const clients = chosen.map((r, i) => clientFrom(r, data, s, Date.now() + i))
    store.bulk({ lists: clients.map((item) => ({ kind: 'clients' as const, item })), removes: chosen.map((r) => ({ kind: 'recurring' as const, id: r.id })) })
    toast(chosen.length === 1 ? `${chosen[0].name} ya está en Mensualidades` : `${chosen.length} clientes en Mensualidades`, {
      action: { label: 'Deshacer', run: () => store.bulk({ removes: clients.map((c) => ({ kind: 'clients' as const, id: c.id })), lists: chosen.map((item) => ({ kind: 'recurring' as const, item })) }) },
    })
    onDone()
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title="Traer de Recurrentes"
      subtitle="Quita la marca a los que no sean clientes."
      footer={
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary" disabled={!chosen.length} onClick={bring}>
            {chosen.length ? `Traer ${chosen.length === 1 ? '1 cliente' : `${chosen.length} clientes`}` : 'Marca al menos uno'}
          </button>
        </div>
      }
    >
      {list.length ? (
        <>
          <ul className="divide-y divide-divider">
            {list.map((r) => {
              const on = !off.has(r.id)
              const currency = ctx.acc.get(r.accountId ?? '')?.currency
              return (
                <li key={r.id}>
                  <button type="button" role="checkbox" aria-checked={on} aria-labelledby={`${fid}-${r.id}`} className="row-btn py-3" onClick={() => flip(r.id)}>
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-[8px] ${on ? 'bg-pill text-on-pill' : 'border-2 border-line'}`} aria-hidden="true">
                      {on ? <Check size={16} strokeWidth={3} /> : null}
                    </span>
                    <Avatar name={r.name} size={36} />
                    <span id={`${fid}-${r.id}`} className="min-w-0 flex-1">
                      <span className="block font-medium [overflow-wrap:anywhere]">{r.name}</span>
                      <span className="block text-[13px] text-mute">
                        {r.nextDate < today ? 'Pendiente desde el' : 'Próximo cobro:'} {fmtDay(r.nextDate, s.locale)}
                      </span>
                    </span>
                    <span className="text-right">
                      <Money cents={r.amount} currency={currency} className="block font-semibold" />
                      <span className="block text-[13px] text-mute">{perWord(r.freq as FeeFreq)}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="mt-4 rounded-[14px] bg-raised p-3.5 text-sm text-mute">Pasan con su monto y su fecha, y salen de Recurrentes para no contarse dos veces. Desde ahí, lo que te pagan entra en «Disponible hoy» cuando lo recibes, no antes.</p>
        </>
      ) : (
        <p className="text-sm text-mute">No tienes ingresos fijos que traer.</p>
      )}
    </Sheet>
  )
}
