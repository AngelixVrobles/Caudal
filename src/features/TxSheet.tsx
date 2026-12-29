import { useId, useLayoutEffect, useState } from 'react'
import { ChevronDown, Copy, HandCoins, Plus, Target, Trash2, X } from 'lucide-react'
import type { Account, AppData, Category, Split, Tx } from '../data/types'
import { store, useData } from '../data/store'
import { useDerived, openSheet } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { AmountInput, Field, Segmented } from '../ui/Field'
import { AccountSelect, CategorySelect, QuickCats } from '../ui/pickers'
import { Empty } from '../ui/bits'
import { focusError } from '../ui/focus'
import { toast } from '../ui/toast'
import { useMoney } from '../ui/Money'
import { addDays, fmtDay, type ISODate } from '../lib/dates'
import { merchantKey, norm, uid } from '../lib/text'
import { mainOf, nextDay } from '../engine/cards'
import { between, txBase } from '../engine/finance'
import { defaultAccount, guessCategory } from '../engine/parse'
import { goalAfterTx, goalLink, withContribution } from '../engine/goals'
import { owedAfterTx, withPayment } from '../engine/owed'
import type { Ends } from './forms'

type Kind = 'expense' | 'income' | 'transfer'

/** The parts banks here usually offer for a purchase on a card. */
export const PARTS = [3, 6, 9, 12, 18, 24, 36]

/** Categories used most in the last 90 days, topped up with the starter order. */
export function topCategories(data: AppData, kind: 'expense' | 'income', today: ISODate, n = 8): Category[] {
  const since = addDays(today, -90)
  const count = new Map<string, number>()
  for (const t of data.txs) {
    if (t.date < since) break
    if (t.type === kind && t.categoryId) count.set(t.categoryId, (count.get(t.categoryId) ?? 0) + 1)
  }
  const live = data.categories.filter((c) => c.kind === kind && !c.archived)
  const ranked = [...live].sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0) || a.order - b.order)
  return ranked.slice(0, n)
}

export function recentPayees(data: AppData, kind: 'expense' | 'income', n = 40): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of data.txs) {
    if (t.type !== kind || !t.payee) continue
    const k = t.payee.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(t.payee)
    if (out.length >= n) break
  }
  return out
}

/** The keyword a rule should look for in future payees. */
export function ruleMatchFor(payee: string): string {
  const k = merchantKey(payee)
  if (!k) return norm(payee)
  return norm(payee).includes(k) ? k : k.split(' ')[0]
}

interface SplitRow {
  key: string
  categoryId?: string
  amount: number | null
}

export function TxSheet({ tx, draft, top, onClose, onDone }: { tx?: Tx; draft?: Partial<Tx>; top: boolean } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const src = tx ?? draft ?? {}
  const isAdjust = src.type === 'adjust'
  // A loan you made or a payment back: the debt in «Me deben» follows this movement.
  const link = tx ? ctx.owed.get(tx.id) : undefined
  const paid = link?.r.payments.find((p) => p.id === link.paymentId)
  // The transfer of a contribution: its goal follows it too.
  const goal = tx && !link ? goalLink(data.goals, tx) : undefined
  // Deleted from a window opened over this one (its goal), there is nothing left to edit once that one closes.
  const here = !!tx && data.txs.some((t) => t.id === tx.id)
  const [was] = useState(here)
  const gone = top && was && !here
  useLayoutEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  const [kind, setKind] = useState<Kind>(src.type === 'income' || src.type === 'transfer' ? src.type : 'expense')
  const [amount, setAmount] = useState<number | null>(src.amount !== undefined ? Math.abs(src.amount) : null)
  const [adjustSign, setAdjustSign] = useState<1 | -1>((src.amount ?? 0) < 0 ? -1 : 1)
  const [payee, setPayee] = useState(src.payee ?? '')
  const [categoryId, setCategoryId] = useState<string | undefined>(src.categoryId)
  const [catTouched, setCatTouched] = useState(!!tx?.categoryId || !!draft?.categoryId)
  const [accountId, setAccountId] = useState<string | undefined>(src.accountId ?? defaultAccount(data, today, src.type === 'income' || src.type === 'transfer' ? src.type : 'expense'))
  const [accTouched, setAccTouched] = useState(!!src.accountId)
  const [toAccountId, setToAccountId] = useState<string | undefined>(src.toAccountId)
  const [toAmount, setToAmount] = useState<number | null>(src.toAmount ?? null)
  const [date, setDate] = useState<ISODate>(src.date ?? today)
  const [note, setNote] = useState(src.note ?? '')
  const [tags, setTags] = useState((src.tags ?? []).join(' '))
  const [splitOn, setSplitOn] = useState(!!src.splits?.length)
  const [splits, setSplits] = useState<SplitRow[]>(() =>
    src.splits?.length
      ? src.splits.map((s) => ({ key: uid(6), categoryId: s.categoryId, amount: s.amount }))
      : [
          { key: uid(6), categoryId: src.categoryId, amount: null },
          { key: uid(6), categoryId: undefined, amount: null },
        ],
  )
  const [months, setMonths] = useState<number | null>(src.months ?? 1)
  const [makeRule, setMakeRule] = useState(false)
  const [tried, setTried] = useState(false)
  const [moreOpen, setMoreOpen] = useState(!!(src.note || src.tags?.length || src.splits?.length))

  const live = data.accounts.filter((a) => !a.archived)
  const from = accountId ? ctx.acc.get(accountId) : undefined
  const to = toAccountId ? ctx.acc.get(toAccountId) : undefined
  const crossCurrency = kind === 'transfer' && !!from && !!to && from.currency !== to.currency
  const known = (c: string) => c === ctx.s.baseCurrency || !!ctx.s.rates[c]
  const autoTo = crossCurrency && from && to && amount && known(from.currency) && known(to.currency) ? between(ctx, amount, from.currency, to.currency) : null
  const toAmt = toAmount ?? autoTo
  const onCard = kind === 'expense' && !isAdjust && from?.type === 'credit' ? from : undefined
  const catKind = kind === 'income' ? 'income' : 'expense'
  const quick = topCategories(data, catKind, today)
  const payees = recentPayees(data, catKind)
  const splitSum = splits.reduce((s, r) => s + (r.amount ?? 0), 0)
  const guessed = payee.trim() ? guessCategory(data, payee, catKind) : {}
  const ruleOffer = !isAdjust && kind !== 'transfer' && !splitOn && catTouched && !!categoryId && payee.trim().length > 1 && guessed.id !== categoryId

  const errors: Record<string, string> = {}
  if (!amount || amount <= 0) errors.amount = 'Escribe un monto mayor que cero.'
  if (!accountId || !from) errors.account = 'Elige una cuenta.'
  if (kind === 'transfer' && !isAdjust) {
    if (!toAccountId) errors.to = 'Elige la cuenta de destino.'
    else if (toAccountId === accountId) errors.to = 'Elige una cuenta distinta a la de origen.'
    if (crossCurrency && (!toAmt || toAmt <= 0)) errors.toAmount = 'Escribe cuánto llegó a la otra cuenta.'
  }
  if (onCard && (!months || months > 60)) errors.months = 'Escribe cuántas cuotas son, de 2 a 60.'
  if (splitOn && kind !== 'transfer' && amount) {
    if (splits.some((r) => !r.categoryId || !r.amount)) errors.splits = 'Cada división necesita categoría y monto.'
    else if (splitSum !== amount) errors.splits = splitSum < amount ? `Faltan ${money(amount - splitSum)} por dividir.` : `Te pasaste por ${money(splitSum - amount)}.`
  }
  const valid = Object.keys(errors).length === 0
  const err = (k: string) => (tried ? errors[k] : undefined)

  const changePayee = (v: string) => {
    setPayee(v)
    if (!catTouched) {
      const g = v.trim() ? guessCategory(data, v, catKind) : {}
      setCategoryId(g.id)
    }
  }
  const changeKind = (k: Kind) => {
    setKind(k)
    // A new movement follows the type: income goes to where income usually lands, not to a card.
    if (!accTouched) setAccountId(defaultAccount(data, today, k))
    if (k !== 'transfer' && !catTouched) {
      const g = payee.trim() ? guessCategory(data, payee, k) : {}
      setCategoryId(g.id ?? (k === 'income' ? 'otros_ingresos' : undefined))
    }
  }
  const pickAcc = (id: string | undefined) => {
    setAccountId(id)
    setAccTouched(true)
  }
  const pickCat = (id: string | undefined) => {
    setCategoryId(id)
    setCatTouched(true)
  }

  const build = (): Tx | null => {
    if (!valid || !amount || !accountId) return null
    const tagList = tags
      .split(/[\s,]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean)
      .slice(0, 8)
    const type: Tx['type'] = isAdjust ? 'adjust' : kind
    const t: Tx = {
      id: tx?.id ?? draft?.id ?? uid(),
      date,
      amount: isAdjust ? adjustSign * amount : amount,
      type,
      accountId,
      payee: payee.trim() || (type === 'transfer' ? 'Transferencia' : type === 'adjust' ? 'Ajuste de saldo' : (ctx.cat.get(categoryId ?? '')?.name ?? (type === 'income' ? 'Ingreso' : 'Gasto'))),
      source: tx?.source ?? draft?.source ?? 'manual',
      createdAt: tx?.createdAt ?? Date.now(),
    }
    if (type === 'transfer') {
      t.toAccountId = toAccountId
      if (crossCurrency && toAmt) t.toAmount = toAmt
    } else if (type !== 'adjust') {
      if (splitOn) t.splits = splits.map((r): Split => ({ categoryId: r.categoryId as string, amount: r.amount as number }))
      else if (categoryId) t.categoryId = categoryId
      if (onCard && months && months > 1) t.months = months
    }
    if (note.trim()) t.note = note.trim().slice(0, 500)
    if (tagList.length) t.tags = tagList
    if (tx?.recurringId) t.recurringId = tx.recurringId
    return t
  }

  const save = () => {
    setTried(true)
    const t = build()
    if (!t) return focusError()
    // What it is worth in the goal or the debt: the same as before unless the money itself changed, so that no cents are lost to the exchange rate.
    const worth = (before: number) => (tx && t.amount === tx.amount && t.accountId === tx.accountId ? before : Math.abs(txBase(ctx, t)))
    if (goal && tx) {
      const { c } = goal
      const g = goalAfterTx(goal, { txId: t.id, date: t.date, base: worth(Math.abs(c.amount)) })
      store.bulk({ removeTxs: [tx], txs: [t], lists: [{ kind: 'goals', item: g }] })
      toast('Cambios guardados, también en la meta', { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: [t], txs: [tx], lists: [{ kind: 'goals', item: goalAfterTx({ g, c }, { txId: tx.id, date: c.date, base: Math.abs(c.amount) }) }] }) } })
      onDone(t.id)
      return
    }
    if (link && tx) {
      const r = owedAfterTx(link, { date: t.date, base: worth(link.role === 'out' ? link.r.amount : (paid?.amount ?? 0)), accountId: t.accountId })
      store.bulk({ removeTxs: [tx], txs: [t], lists: [{ kind: 'receivables', item: r }] })
      toast(`Cambios guardados, también en ${r.clientId ? 'Mensualidades' : '«Me deben»'}`, { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: [t], txs: [tx], lists: [{ kind: 'receivables', item: link.r }] }) } })
      onDone(t.id)
      return
    }
    store.saveTx(t, tx)
    if (makeRule && ruleOffer && categoryId) {
      store.upsert('rules', { id: uid(), match: ruleMatchFor(payee), categoryId, createdAt: Date.now() })
    }
    const prev = tx
    toast(prev ? 'Cambios guardados' : 'Movimiento guardado', {
      action: { label: 'Deshacer', run: () => (prev ? store.saveTx(prev, t) : store.removeTx(t)) },
    })
    onDone(t.id)
  }
  const del = () => {
    if (!tx) return
    if (link) {
      const r = owedAfterTx(link, null)
      store.bulk({ removeTxs: [tx], lists: [{ kind: 'receivables', item: r }] })
      toast(link.role === 'pay' ? (r.clientId ? `Pago eliminado: ${r.person} vuelve a quedar pendiente` : 'Pago eliminado: vuelve a contar en lo que te deben') : 'Movimiento eliminado; el préstamo sigue en «Me deben»', { action: { label: 'Deshacer', run: () => store.bulk({ txs: [tx], lists: [{ kind: 'receivables', item: paid ? withPayment(r, paid) : link.r }] }) } })
      onDone()
      return
    }
    if (goal) {
      const { id: _old, ...c } = goal.c
      const item = goalAfterTx(goal, null)
      store.bulk({ removeTxs: [tx], lists: [{ kind: 'goals', item }] })
      toast(`Movimiento eliminado, también de «${goal.g.name}»`, { action: { label: 'Deshacer', run: () => store.bulk({ txs: [tx], lists: [{ kind: 'goals', item: withContribution(item, { ...c, txId: tx.id }) }] }) } })
      onDone()
      return
    }
    store.removeTx(tx)
    toast('Movimiento eliminado', { action: { label: 'Deshacer', run: () => store.saveTx(tx) } })
    onDone()
  }
  const duplicate = () => {
    if (!tx) return
    const copy: Tx = { ...tx, id: uid(), date: today, createdAt: Date.now(), source: 'manual' }
    delete copy.recurringId
    store.saveTx(copy)
    toast('Duplicado con fecha de hoy', { action: { label: 'Deshacer', run: () => store.removeTx(copy) } })
    onDone(copy.id)
  }

  if (!live.length && !tx) {
    return (
      <Sheet open onClose={onClose} title="Agregar movimiento">
        <Empty icon="Wallet" title="Primero crea una cuenta" body="Cada movimiento sale de una cuenta o entra a ella: efectivo, débito o tarjeta.">
          <button type="button" className="btn btn-primary" onClick={() => openSheet({ kind: 'account' }, (id) => id && pickAcc(id))}>
            <Plus size={18} aria-hidden="true" /> Crear cuenta
          </button>
        </Empty>
      </Sheet>
    )
  }

  const title = goal ? (goal.c.amount < 0 ? 'Retiro de una meta' : 'Aporte a una meta') : link?.role === 'out' ? 'Préstamo' : link?.r.kind === 'loan' ? 'Te devolvieron' : isAdjust ? 'Ajuste de saldo' : tx ? 'Editar movimiento' : kind === 'income' ? 'Nuevo ingreso' : kind === 'transfer' ? 'Nueva transferencia' : 'Nuevo gasto'

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={title}
      footer={
        <div className="flex items-center gap-2">
          {tx ? (
            <>
              <button type="button" className="btn btn-danger btn-sm" onClick={del}>
                <Trash2 size={16} aria-hidden="true" /> Eliminar
              </button>
              {!isAdjust && !link && !goal ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={duplicate}>
                  <Copy size={16} aria-hidden="true" /> Duplicar
                </button>
              ) : null}
            </>
          ) : null}
          <button type="submit" form={`${fid}-form`} className="btn btn-primary ml-auto min-w-[120px]">
            Guardar
          </button>
        </div>
      }
    >
      <form
        id={`${fid}-form`}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        {link ? (
          <div className="flex items-start gap-3 rounded-[16px] bg-raised p-3.5">
            <HandCoins size={20} className="mt-0.5 shrink-0 text-mute" aria-hidden="true" />
            <div className="min-w-0 flex-1 text-sm">
              <p>
                {link.role === 'out' ? `Es el préstamo a ${link.r.person}` : `Es un pago de ${link.r.person}`}
                {link.r.concept && link.r.concept !== 'Préstamo' ? ` por ${link.r.concept}` : ''}. Si lo cambias aquí, también cambia en {link.r.clientId ? 'Mensualidades' : '«Me deben»'}.
              </p>
              <button type="button" className="link mt-1 text-sm" onClick={() => openSheet({ kind: 'owed', owed: link.r }, () => onDone())}>
                {link.r.clientId ? 'Ver el cobro' : 'Ver la deuda'}
              </button>
            </div>
          </div>
        ) : goal ? (
          <div className="flex items-start gap-3 rounded-[16px] bg-raised p-3.5">
            <Target size={20} className="mt-0.5 shrink-0 text-mute" aria-hidden="true" />
            <div className="min-w-0 flex-1 text-sm">
              <p>
                {goal.c.amount < 0 ? 'Salió de' : 'Es un aporte a'} «{goal.g.name}». Si lo cambias aquí, también cambia en la meta.
              </p>
              <button type="button" className="link mt-1 text-sm" onClick={() => openSheet({ kind: 'contribute', goal: goal.g }, () => onDone())}>
                Ver la meta
              </button>
            </div>
          </div>
        ) : !isAdjust ? (
          <Segmented<Kind>
            label="Tipo de movimiento"
            value={kind}
            onChange={changeKind}
            options={[
              { value: 'expense', label: 'Gasto' },
              { value: 'income', label: 'Ingreso' },
              { value: 'transfer', label: 'Transferencia' },
            ]}
          />
        ) : (
          <Segmented<'1' | '-1'>
            label="Dirección del ajuste"
            value={adjustSign === 1 ? '1' : '-1'}
            onChange={(v) => setAdjustSign(v === '1' ? 1 : -1)}
            options={[
              { value: '1', label: 'Suma al saldo' },
              { value: '-1', label: 'Resta al saldo' },
            ]}
          />
        )}

        <Field label="Monto" htmlFor={`${fid}-amt`} error={err('amount')}>
          <AmountInput id={`${fid}-amt`} value={amount} onChange={setAmount} currency={from?.currency} large autoFocus={!tx} ariaInvalid={!!err('amount')} />
        </Field>

        {kind === 'transfer' && !isAdjust ? (
          <>
            <Field label="Desde" htmlFor={`${fid}-from`} error={err('account')}>
              <AccountSelect id={`${fid}-from`} value={accountId} onChange={pickAcc} accounts={data.accounts} noneLabel="Elige una cuenta" ariaInvalid={!!err('account')} />
            </Field>
            <Field label="Hacia" htmlFor={`${fid}-to`} error={err('to')}>
              <AccountSelect id={`${fid}-to`} value={toAccountId} onChange={setToAccountId} accounts={data.accounts} exclude={accountId} noneLabel="Elige una cuenta" ariaInvalid={!!err('to')} />
            </Field>
            {crossCurrency && to && from ? (
              <Field label={`Llegó a ${to.name}`} htmlFor={`${fid}-toamt`} error={err('toAmount')} hint={ctx.s.rates[from.currency] || ctx.s.rates[to.currency] ? 'Calculado con tus tipos de cambio; corrígelo si tu banco usó otro.' : undefined}>
                <AmountInput
                  id={`${fid}-toamt`}
                  value={toAmt}
                  onChange={setToAmount}
                  currency={to.currency}
                  ariaInvalid={!!err('toAmount')}
                />
              </Field>
            ) : null}
          </>
        ) : !isAdjust ? (
          <>
            <Field label={kind === 'income' ? 'De quién o por qué' : 'Comercio o concepto'} htmlFor={`${fid}-payee`}>
              <input
                id={`${fid}-payee`}
                className="input"
                value={payee}
                onChange={(e) => changePayee(e.target.value)}
                list={`${fid}-payees`}
                autoComplete="off"
                placeholder={kind === 'income' ? 'Ej. Nómina, cliente, venta' : 'Ej. Colmado, Uber, alquiler'}
                maxLength={80}
              />
              <datalist id={`${fid}-payees`}>
                {payees.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </Field>
            {!splitOn ? (
              <div>
                <div className="label" id={`${fid}-catl`}>
                  Categoría
                </div>
                <QuickCats categories={quick} value={categoryId} onChange={pickCat} label="Categorías frecuentes" />
                <div className="mt-2">
                  <CategorySelect id={`${fid}-cat`} value={categoryId} onChange={pickCat} categories={data.categories} kind={catKind} allowNone />
                </div>
                {!catTouched && categoryId && guessed.source ? (
                  <p className="hint mt-1.5">
                    {guessed.source === 'rule' ? 'Elegida por una de tus reglas.' : guessed.source === 'history' ? 'Elegida porque así la categorizaste antes.' : guessed.source === 'business' ? 'Elegida por el nombre de tu negocio.' : 'Sugerida por el nombre del comercio.'}
                  </p>
                ) : null}
              </div>
            ) : null}
            <Field label="Cuenta" htmlFor={`${fid}-acc`} error={err('account')}>
              <AccountSelect id={`${fid}-acc`} value={accountId} onChange={pickAcc} accounts={data.accounts} noneLabel="Elige una cuenta" ariaInvalid={!!err('account')} />
            </Field>
            {onCard ? <PartsField card={onCard} amount={amount} date={date} value={months} onChange={setMonths} error={err('months')} /> : null}
          </>
        ) : (
          <Field label="Cuenta" htmlFor={`${fid}-acc`} error={err('account')}>
            <AccountSelect id={`${fid}-acc`} value={accountId} onChange={pickAcc} accounts={data.accounts} noneLabel="Elige una cuenta" ariaInvalid={!!err('account')} />
          </Field>
        )}

        <Field label="Fecha" htmlFor={`${fid}-date`}>
          <div className="flex flex-wrap items-center gap-2">
            <input id={`${fid}-date`} type="date" className="input flex-1 min-w-[160px]" value={date} max={addDays(today, 366)} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <button type="button" className="chip" aria-pressed={date === today} onClick={() => setDate(today)}>
              Hoy
            </button>
            <button type="button" className="chip" aria-pressed={date === addDays(today, -1)} onClick={() => setDate(addDays(today, -1))}>
              Ayer
            </button>
          </div>
        </Field>

        {ruleOffer ? (
          <label className="flex items-start gap-3 rounded-[12px] bg-raised p-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[#3d5cf5]" checked={makeRule} onChange={(e) => setMakeRule(e.target.checked)} />
            <span>
              Usar siempre <strong>{ctx.cat.get(categoryId ?? '')?.name}</strong> para «{payee.trim()}»
            </span>
          </label>
        ) : null}

        {!isAdjust ? (
          <div>
            <button type="button" className="flex min-h-[44px] w-full items-center justify-between text-left font-semibold" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
              {kind === 'transfer' ? 'Nota y etiquetas' : 'Nota, etiquetas y división'}
              <ChevronDown size={18} className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {moreOpen ? (
              <div className="mt-2 flex flex-col gap-4">
                <Field label="Nota" htmlFor={`${fid}-note`}>
                  <textarea id={`${fid}-note`} className="input min-h-[72px] py-3" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
                </Field>
                <Field label="Etiquetas" htmlFor={`${fid}-tags`} hint="Sepáralas con espacios. Ej. viaje-samana trabajo">
                  <input id={`${fid}-tags`} className="input" value={tags} onChange={(e) => setTags(e.target.value)} autoComplete="off" />
                </Field>
                {kind !== 'transfer' ? (
                  <div>
                    <label className="flex min-h-[44px] items-center gap-3 font-medium">
                      <input type="checkbox" className="h-5 w-5 accent-[#3d5cf5]" checked={splitOn} onChange={(e) => setSplitOn(e.target.checked)} />
                      Dividir en varias categorías
                    </label>
                    {splitOn ? (
                      <div className="mt-2 flex flex-col gap-2">
                        {splits.map((r, i) => (
                          <div key={r.key} className="flex items-center gap-2">
                            <div className="flex-1">
                              <CategorySelect
                                value={r.categoryId}
                                onChange={(v) => setSplits(splits.map((x) => (x.key === r.key ? { ...x, categoryId: v } : x)))}
                                categories={data.categories}
                                kind={catKind}
                                allowNone
                                noneLabel="Categoría"
                              />
                            </div>
                            <div className="w-[42%]">
                              <AmountInput
                                value={r.amount}
                                onChange={(v) => setSplits(splits.map((x) => (x.key === r.key ? { ...x, amount: v } : x)))}
                                currency={from?.currency}
                                ariaLabel={`Monto de la división ${i + 1}`}
                              />
                            </div>
                            <button
                              type="button"
                              className="icon-btn shrink-0"
                              aria-label={`Quitar división ${i + 1}`}
                              disabled={splits.length <= 2}
                              onClick={() => setSplits(splits.filter((x) => x.key !== r.key))}
                            >
                              <X size={18} aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                        <div className="flex items-center justify-between gap-2">
                          <button type="button" className="btn btn-soft btn-sm" onClick={() => setSplits([...splits, { key: uid(6), amount: amount && splitSum < amount ? amount - splitSum : null }])}>
                            <Plus size={16} aria-hidden="true" /> Agregar división
                          </button>
                          {amount ? (
                            <span className={`text-sm ${splitSum === amount ? 'text-pos' : 'text-mute'}`}>
                              {money(splitSum)} de {money(amount)}
                            </span>
                          ) : null}
                        </div>
                        {err('splits') ? (
                          <p className="text-[13px] font-medium text-neg" role="alert">
                            {err('splits')}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <Field label="Nota" htmlFor={`${fid}-note`}>
            <input id={`${fid}-note`} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </Field>
        )}
        {tried && !valid ? (
          <p className="sr-only" role="alert">
            Revisa los campos marcados.
          </p>
        ) : null}
      </form>
    </Sheet>
  )
}

/** A purchase on a card: all at once, or a part of it with each statement. */
function PartsField({ card, amount, date, value, onChange, error }: { card: Account; amount: number | null; date: ISODate; value: number | null; onChange: (n: number | null) => void; error?: string }) {
  const { ctx } = useDerived()
  const money = useMoney()
  const fid = useId()
  const [other, setOther] = useState(value !== 1 && value !== null && !PARTS.includes(value))
  const cutDay = mainOf(ctx, card).cutDay
  const n = value ?? 0
  const hint =
    n > 1 && amount
      ? `${n} pagos de ${money(Math.round(amount / n), { currency: card.currency })}${cutDay ? `; el primero, en el corte del ${fmtDay(nextDay(date, cutDay), ctx.s.locale)}` : ''}. Si el banco le suma intereses, escribe arriba el total que vas a pagar.`
      : undefined
  return (
    <Field label="Cuotas" htmlFor={fid} error={error} hint={hint}>
      <div className="flex gap-2">
        <select
          id={fid}
          className="input flex-1"
          value={other ? 'other' : String(n || 1)}
          onChange={(e) => {
            const o = e.target.value === 'other'
            setOther(o)
            onChange(o ? null : Number(e.target.value))
          }}
        >
          <option value="1">Un solo pago</option>
          {PARTS.map((p) => (
            <option key={p} value={p}>
              {p} cuotas
            </option>
          ))}
          <option value="other">Otra cantidad</option>
        </select>
        {other ? (
          <input
            className="input num w-[96px] shrink-0"
            inputMode="numeric"
            autoComplete="off"
            aria-label="Cuántas cuotas"
            aria-invalid={!!error || undefined}
            placeholder="Ej. 10"
            value={value ?? ''}
            onChange={(e) => {
              const v = Number(e.target.value.replace(/\D/g, '').slice(0, 2))
              onChange(v > 1 ? v : null)
            }}
          />
        ) : null}
      </div>
    </Field>
  )
}
