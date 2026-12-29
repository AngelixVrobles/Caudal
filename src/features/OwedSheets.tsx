import { useId, useState } from 'react'
import { Copy, MessageCircle, Share2, Trash2 } from 'lucide-react'
import type { AppData, Receivable, Tx } from '../data/types'
import { store, useData } from '../data/store'
import { useDerived } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { AmountInput, Field, Segmented, Toggle } from '../ui/Field'
import { AccountSelect, CategorySelect } from '../ui/pickers'
import { Meter } from '../ui/bits'
import { Money, useMoney } from '../ui/Money'
import { focusError } from '../ui/focus'
import { toast } from '../ui/toast'
import { addDays, addMonths, fmtDay, type ISODate } from '../lib/dates'
import { waLink } from '../lib/phone'
import { greetName, lowerFirst, norm, uid } from '../lib/text'
import { clientsNamed, comingFees, feeName, leftIn } from '../engine/clients'
import { defaultAccount, guessCategory } from '../engine/parse'
import type { Ends } from './forms'
import { debtors, knownPeople, leftOf, loanBackPayee, loanTx, paidOf, paymentTx, samePerson, unpriced } from '../engine/owed'

type Kind = Receivable['kind']

// --- movements ----------------------------------------------------------------------------------

/** The movements a debt made, so they leave and come back with it. */
function linkedTxs(data: AppData, r: Receivable): Tx[] {
  const ids = new Set([r.txId, ...r.payments.map((p) => p.txId)].filter(Boolean))
  return ids.size ? data.txs.filter((t) => ids.has(t.id)) : []
}

/** Accounts in your main currency first: a debt is counted in it. */
function moneyAccounts(data: AppData, base: string, keep?: string) {
  const live = data.accounts.filter((a) => !a.archived && a.type !== 'credit' && a.type !== 'loan')
  const same = live.filter((a) => a.currency === base || a.id === keep)
  return same.length ? same : live
}

// --- the debt ------------------------------------------------------------------------------------

/** `takeOut`: whether a new loan starts as money that left one of your accounts. */
export function OwedSheet({ owed, draft, takeOut: startOut = true, onClose, onDone }: { owed?: Receivable; draft?: Partial<Receivable>; takeOut?: boolean } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const src = owed ?? draft ?? {}
  const [kind, setKind] = useState<Kind>(src.kind ?? 'sale')
  const [person, setPerson] = useState(src.person ?? '')
  const [amount, setAmount] = useState<number | null>(src.amount ?? null)
  const [concept, setConcept] = useState(src.concept ?? '')
  const [catTouched, setCatTouched] = useState(!!src.categoryId)
  const [categoryId, setCategoryId] = useState<string | undefined>(src.categoryId)
  const accounts = moneyAccounts(data, ctx.s.baseCurrency, src.accountId)
  const [accountId, setAccountId] = useState<string | undefined>(src.accountId ?? defaultAccount({ ...data, accounts }, today, 'expense'))
  const [takeOut, setTakeOut] = useState(owed ? !!owed.txId : startOut)
  const [date, setDate] = useState<ISODate>(src.date ?? today)
  const [due, setDue] = useState<string>(src.due ?? '')
  const [note, setNote] = useState(src.note ?? '')
  const [tried, setTried] = useState(false)
  const people = knownPeople(data.receivables)
  const paid = owed ? paidOf(owed) : 0
  const guessed = kind === 'sale' && !catTouched && concept.trim() ? guessCategory(data, concept, 'income').id : undefined
  const fallbackCat = data.categories.find((c) => c.id === 'otros_ingresos' && !c.archived)?.id ?? data.categories.find((c) => c.kind === 'income' && !c.archived)?.id
  const cat = catTouched ? categoryId : (guessed ?? categoryId ?? fallbackCat)
  const loanOut = kind === 'loan' && takeOut

  const errors: Record<string, string> = {}
  if (!person.trim()) errors.person = 'Escribe quién te debe.'
  if (!amount || amount <= 0) errors.amount = 'Escribe un monto mayor que cero.'
  else if (owed && amount < paid) errors.amount = `Ya te pagó ${money(paid)}: el total no puede ser menor.`
  const noRate = unpriced(data, ctx.s, accountId)
  if (loanOut && !accountId) errors.account = 'Elige de qué cuenta salió.'
  else if (loanOut && noRate) errors.account = `Falta poner en Ajustes a cómo está el ${noRate}.`
  if (due && due < date) errors.due = 'La fecha de pago no puede ser antes del préstamo o la venta.'
  const err = (k: string) => (tried ? errors[k] : undefined)

  const save = () => {
    setTried(true)
    if (Object.keys(errors).length || !amount) return focusError()
    const name = person.trim().replace(/\s+/g, ' ').slice(0, 40)
    const r: Receivable = {
      id: owed?.id ?? uid(),
      person: name,
      concept: concept.trim().slice(0, 60) || (kind === 'loan' ? 'Préstamo' : ''),
      kind,
      amount,
      date,
      payments: owed?.payments ?? [],
      createdAt: owed?.createdAt ?? Date.now(),
    }
    if (due) r.due = due
    if (note.trim()) r.note = note.trim().slice(0, 200)
    if (kind === 'sale' && cat) r.categoryId = cat
    if (owed?.closedAt && paid < amount && owed.forgiven) {
      // Still settled: what was written off follows the new total.
      r.closedAt = owed.closedAt
      r.forgiven = amount - paid
    } else if (paid >= amount) {
      // Paid in full already: settled on the day of the last payment.
      r.closedAt = owed?.closedAt ?? r.payments.reduce((d, p) => (p.date > d ? p.date : d), r.date)
    }
    const txs: Tx[] = []
    const removeTxs: Tx[] = []
    const prevOut = owed?.txId ? data.txs.find((t) => t.id === owed.txId) : undefined
    if (loanOut && accountId) {
      r.accountId = accountId
      const t = loanTx(data, ctx.s, r, accountId, prevOut)
      // What left in dollars stays as it was, whatever the rate says today.
      if (owed && prevOut?.accountId === accountId && owed.amount === amount) t.amount = prevOut.amount
      r.txId = t.id
      txs.push(t)
      if (prevOut && prevOut.date !== t.date) removeTxs.push(prevOut)
    } else if (prevOut) removeTxs.push(prevOut)
    // Payments already made follow a new name or category.
    for (const p of r.payments) {
      const t = p.txId ? data.txs.find((x) => x.id === p.txId) : undefined
      if (!t) continue
      const next: Tx = kind === 'loan' ? { ...t, payee: loanBackPayee(name) } : { ...t, payee: name, ...(r.categoryId && t.type === 'income' ? { categoryId: r.categoryId } : {}) }
      if (next.payee !== t.payee || next.categoryId !== t.categoryId) txs.push(next)
    }
    store.bulk({ txs, removeTxs, lists: [{ kind: 'receivables', item: r }] })
    toast(owed ? 'Cambios guardados' : `Anotado: ${name} te debe ${money(amount)}`)
    onDone(r.id)
  }

  const settle = () => {
    if (!owed) return
    const open = !owed.closedAt
    const next: Receivable = { ...owed }
    if (open) {
      next.closedAt = today
      next.forgiven = leftOf(owed)
    } else {
      delete next.closedAt
      delete next.forgiven
    }
    store.upsert('receivables', next)
    toast(open ? `Listo: ${owed.person} ya no te debe esto` : 'Deuda abierta de nuevo', { action: { label: 'Deshacer', run: () => store.upsert('receivables', owed) } })
    onDone()
  }
  const del = () => {
    if (!owed) return
    const txs = linkedTxs(data, owed)
    store.bulk({ removes: [{ kind: 'receivables', id: owed.id }], removeTxs: txs })
    toast(txs.length ? 'Deuda eliminada, con sus movimientos' : 'Deuda eliminada', { action: { label: 'Deshacer', run: () => store.bulk({ lists: [{ kind: 'receivables', item: owed }], txs }) } })
    onDone()
  }

  const quickDue = [
    { label: 'En una semana', date: addDays(date, 7) },
    { label: 'En 15 días', date: addDays(date, 15) },
    { label: 'En un mes', date: addMonths(date, 1) },
  ]

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={owed ? 'Editar lo que te deben' : '¿Quién te debe?'}
      footer={
        <div className="flex items-center gap-2">
          {owed ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={settle}>
                {owed.closedAt ? 'Abrir de nuevo' : 'Dar por saldada'}
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={del} aria-label="Eliminar deuda">
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </>
          ) : null}
          <button type="button" className="btn btn-primary ml-auto min-w-[120px]" onClick={save}>
            Guardar
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {!owed ? (
          <Segmented<Kind>
            label="Qué es"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'sale', label: 'Venta o trabajo' },
              { value: 'loan', label: 'Préstamo' },
            ]}
          />
        ) : null}
        <p className="hint -mt-2">
          {kind === 'sale' ? 'Algo que vendiste fiado o un trabajo sin cobrar. Cuando te pague, entra como ingreso.' : 'Dinero que prestaste. Cuando te lo devuelva, vuelve a tu cuenta sin contar como ingreso.'}
        </p>
        <Field label="Persona" htmlFor={`${fid}-p`} error={err('person')}>
          <input id={`${fid}-p`} className="input" value={person} onChange={(e) => setPerson(e.target.value)} maxLength={40} autoComplete="off" list={`${fid}-pl`} data-autofocus={!owed ? '' : undefined} aria-invalid={!!err('person') || undefined} />
          <datalist id={`${fid}-pl`}>
            {people.map((p) => (
              <option key={norm(p)} value={p} />
            ))}
          </datalist>
        </Field>
        <Field label="Monto" htmlFor={`${fid}-a`} error={err('amount')} hint={owed && paid ? `Ya te pagó ${money(paid)}.` : undefined}>
          <AmountInput id={`${fid}-a`} value={amount} onChange={setAmount} ariaInvalid={!!err('amount')} />
        </Field>
        <Field label={kind === 'sale' ? '¿De qué?' : '¿Para qué? (opcional)'} htmlFor={`${fid}-c`}>
          <input id={`${fid}-c`} className="input" value={concept} onChange={(e) => setConcept(e.target.value)} maxLength={60} placeholder={kind === 'sale' ? 'Ej. 20 pollos, mensualidad de diciembre…' : 'Ej. Para la inscripción del colegio…'} autoComplete="off" />
        </Field>
        {kind === 'sale' ? (
          <Field label="Cuando te pague, entra en" htmlFor={`${fid}-cat`} hint={guessed && !catTouched ? 'Elegida por lo que escribiste.' : undefined}>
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
        ) : (
          <div>
            {!owed || owed.txId || !owed.payments.length ? <Toggle checked={takeOut} onChange={setTakeOut} label="Salió de una de tus cuentas" description="Le baja el saldo sin contarlo como gasto." /> : null}
            {takeOut ? (
              <Field label="Cuenta" htmlFor={`${fid}-acc`} error={err('account')}>
                <AccountSelect id={`${fid}-acc`} value={accountId} onChange={setAccountId} accounts={accounts} noneLabel="Elige una cuenta" />
              </Field>
            ) : null}
          </div>
        )}
        <Field label={kind === 'sale' ? 'Fecha de la venta' : 'Fecha del préstamo'} htmlFor={`${fid}-d`}>
          <input id={`${fid}-d`} type="date" className="input" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label="¿Cuándo te paga? (opcional)" htmlFor={`${fid}-due`} error={err('due')}>
          <input id={`${fid}-due`} type="date" className="input" value={due} min={date} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <div className="-mt-2 flex flex-wrap gap-2" role="group" aria-label="Fechas rápidas de pago">
          {quickDue.map((q) => (
            <button key={q.label} type="button" className="chip" aria-pressed={due === q.date} onClick={() => setDue(due === q.date ? '' : q.date)}>
              {q.label}
            </button>
          ))}
        </div>
        <Field label="Nota (opcional)" htmlFor={`${fid}-n`}>
          <input id={`${fid}-n`} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoComplete="off" />
        </Field>
      </div>
    </Sheet>
  )
}

// --- a payment ------------------------------------------------------------------------------------

export function OwedPaySheet({ owed, onClose, onDone }: { owed: Receivable } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const left = leftOf(owed)
  const paid = paidOf(owed)
  const accounts = moneyAccounts(data, ctx.s.baseCurrency)
  const [amount, setAmount] = useState<number | null>(left || null)
  const [accountId, setAccountId] = useState<string | undefined>(owed.kind === 'loan' && owed.accountId && accounts.some((a) => a.id === owed.accountId) ? owed.accountId : defaultAccount({ ...data, accounts }, today, 'income'))
  const [date, setDate] = useState<ISODate>(today)
  const [tried, setTried] = useState(false)
  const errors: Record<string, string> = {}
  if (!amount || amount <= 0) errors.amount = 'Escribe cuánto te pagó.'
  else if (amount > left) errors.amount = `Te debe ${money(left)}. Si te debe más, edita la deuda.`
  const noRate = unpriced(data, ctx.s, accountId)
  if (!accountId) errors.account = 'Elige dónde lo recibiste.'
  else if (noRate) errors.account = `Falta poner en Ajustes a cómo está el ${noRate}.`
  const err = (k: string) => (tried ? errors[k] : undefined)
  const half = Math.round(left / 2)

  const save = () => {
    setTried(true)
    if (Object.keys(errors).length || !amount || !accountId) return focusError()
    const t = paymentTx(data, ctx.s, owed, amount, accountId, date)
    const pay = { id: uid(8), date, amount, accountId, txId: t.id, at: Date.now() }
    const next: Receivable = { ...owed, payments: [...owed.payments, pay] }
    const rest = left - amount
    if (rest <= 0) next.closedAt = date
    store.bulk({ txs: [t], lists: [{ kind: 'receivables', item: next }] })
    // Undone after it reached another device, the payment must not come back from there.
    const undone: Receivable = { ...owed, dropped: [...(owed.dropped ?? []), pay.id] }
    toast(rest <= 0 ? `¡Listo! ${owed.person} ya te pagó todo` : `Pago anotado. Te falta cobrar ${money(rest)}`, { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: [t], lists: [{ kind: 'receivables', item: undone }] }) } })
    onDone()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title="Anotar pago"
      subtitle={`${owed.person}${owed.concept ? ` · ${owed.concept}` : ''}`}
      footer={
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary min-w-[120px]" onClick={save}>
            Guardar pago
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-[16px] bg-raised p-4">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-mute">Te debe</span>
            <Money cents={left} className="text-[22px] font-semibold" />
          </div>
          {paid ? (
            <>
              <div className="mt-3">
                <Meter value={paid} max={owed.amount} tone="pos" label={`Pagado ${Math.round((paid / owed.amount) * 100)} por ciento`} />
              </div>
              <p className="mt-1.5 text-[13px] text-mute">
                Ya te pagó <Money cents={paid} /> de <Money cents={owed.amount} />
              </p>
            </>
          ) : null}
        </div>
        <Field label="¿Cuánto te pagó?" htmlFor={`${fid}-a`} error={err('amount')}>
          <AmountInput id={`${fid}-a`} value={amount} onChange={setAmount} large autoFocus ariaInvalid={!!err('amount')} />
        </Field>
        <div className="-mt-2 flex flex-wrap gap-2" role="group" aria-label="Montos rápidos">
          <button type="button" className="chip" aria-pressed={amount === left} onClick={() => setAmount(left)}>
            Todo · {money(left, { decimals: 'never' })}
          </button>
          {half > 0 && half < left ? (
            <button type="button" className="chip" aria-pressed={amount === half} onClick={() => setAmount(half)}>
              La mitad · {money(half, { decimals: 'never' })}
            </button>
          ) : null}
        </div>
        <Field label="¿Dónde lo recibiste?" htmlFor={`${fid}-acc`} error={err('account')} hint={owed.kind === 'loan' ? 'Vuelve a tu cuenta sin contar como ingreso.' : 'Entra como ingreso en su categoría.'}>
          <AccountSelect id={`${fid}-acc`} value={accountId} onChange={setAccountId} accounts={accounts} noneLabel="Elige una cuenta" />
        </Field>
        <Field label="Fecha" htmlFor={`${fid}-d`}>
          <input id={`${fid}-d`} type="date" className="input" value={date} min={owed.date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  )
}

// --- a reminder ------------------------------------------------------------------------------------

/** What someone owes, ready to send. From a client with nothing pending, the charge that comes next. */
export function OwedNoteSheet({ person, clientId, onClose }: { person: string; clientId?: string; onClose: () => void }) {
  const data = useData()
  const { ctx, today } = useDerived()
  const s = ctx.s
  const money = useMoney()
  const fid = useId()
  const c = data.clients.find((x) => x.id === clientId) ?? clientsNamed(data.clients, person)[0]
  const owed = debtors(data.receivables, today).find((x) => samePerson(x.person, person))?.items ?? []
  const items = owed.length || !c ? owed : comingFees(c, data.receivables, s, today, 1)
  const [info, setInfo] = useState(s.payInfo ?? '')
  // Null while the message is the one written here; once changed by hand, it is theirs.
  const [own, setOwn] = useState<string | null>(null)
  const on = (d: ISODate) => fmtDay(d, s.locale)
  const when = (due: string | undefined) => (!due ? '' : due < today ? ` (era para el ${on(due)})` : due === today ? ' (para hoy)' : ` (para el ${on(due)})`)
  // Each one in the money it was agreed in.
  const costs = items.map((r) => {
    const currency = r.fee?.currency ?? s.baseCurrency
    return { r, currency, cents: leftIn(r, currency, s) }
  })
  const sums = new Map<string, number>()
  for (const x of costs) sums.set(x.currency, (sums.get(x.currency) ?? 0) + x.cents)
  const compose = (where: string) => {
    if (!items.length) return ''
    const first = greetName(person)
    const [one] = costs
    const what =
      costs.length === 1 && one.r.clientId
        ? `Hola, ${first}. Te recuerdo la ${lowerFirst(feeName(one.r))}${one.r.concept.includes(' · ') ? ` (${one.r.concept.split(' · ').slice(1).join(' · ')})` : ''}: ${money(one.cents, { currency: one.currency })}${when(one.r.due)}.`
        : `Hola, ${first}. Te escribo para recordarte lo pendiente:\n${costs.map(({ r, cents, currency }) => `- ${r.concept || (r.kind === 'loan' ? 'Préstamo' : 'Pendiente')}: ${money(cents, { currency })}${when(r.due)}`).join('\n')}${
            costs.length > 1 ? `\nEn total: ${[...sums].map(([currency, v]) => money(v, { currency })).join(' y ')}.` : ''
          }`
    return `${what}${where.trim() ? `\n\nPuedes pagar en:\n${where.trim()}` : ''}\n\n¡Gracias!`
  }
  const text = own ?? compose(info)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const editInfo = (v: string) => {
    // Their own wording stays: only the details inside it change.
    if (own !== null && info.trim() && own.includes(info.trim())) setOwn(own.replace(info.trim(), v.trim()))
    setInfo(v)
  }
  /** Where to pay is kept for the next one. */
  const keep = () => {
    const v = info.trim().slice(0, 300)
    if (v === (s.payInfo ?? '')) return
    const next = { ...s }
    if (v) next.payInfo = v
    else delete next.payInfo
    store.saveSettings(next)
  }
  const copy = async () => {
    keep()
    try {
      await navigator.clipboard.writeText(text)
      toast('Mensaje copiado: pégalo donde le escribas')
    } catch {
      toast('No se pudo copiar. Selecciona el texto y cópialo.', { tone: 'error' })
    }
  }
  const share = async () => {
    keep()
    try {
      await navigator.share({ text })
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') void copy()
    }
  }

  return (
    <Sheet
      open
      onClose={() => {
        keep()
        onClose()
      }}
      title="Recordatorio"
      subtitle={`Para ${person}`}
      footer={
        <div className="flex items-center justify-end gap-2">
          {canShare ? (
            <button type="button" className="icon-btn" onClick={() => void share()} aria-label="Enviar por otra app">
              <Share2 size={18} aria-hidden="true" />
            </button>
          ) : null}
          <button type="button" className="btn btn-soft" onClick={() => void copy()}>
            <Copy size={16} aria-hidden="true" /> Copiar
          </button>
          <a className="btn btn-primary" href={waLink(text, c?.phone, s.locale)} target="_blank" rel="noopener noreferrer" onClick={keep}>
            <MessageCircle size={17} aria-hidden="true" /> WhatsApp
          </a>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Mensaje" htmlFor={`${fid}-t`} hint={c?.phone ? 'Puedes cambiarlo. WhatsApp se abre con el mensaje escrito y tú lo envías.' : 'Puedes cambiarlo. En WhatsApp eliges a quién se lo mandas.'}>
          <textarea id={`${fid}-t`} className="input min-h-[176px] resize-y py-3 leading-relaxed" value={text} onChange={(e) => setOwn(e.target.value)} maxLength={1000} />
        </Field>
        <Field label="Dónde te pueden pagar (opcional)" htmlFor={`${fid}-i`} hint="Se agrega al mensaje y queda guardado para los próximos.">
          <textarea id={`${fid}-i`} className="input min-h-[76px] resize-y py-3 leading-relaxed" value={info} onChange={(e) => editInfo(e.target.value)} placeholder="Ej. Banreservas, cuenta de ahorros, número y a nombre de quién" maxLength={300} />
        </Field>
      </div>
    </Sheet>
  )
}
