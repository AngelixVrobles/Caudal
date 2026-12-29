import { useId, useState } from 'react'
import { Archive, ArchiveRestore, Scale, Trash2 } from 'lucide-react'
import type { Account, AccountType, Budget, Business, Category, ColorKey, Contribution, Goal, GoalKind, ListDoc, Recurring, Tx } from '../data/types'
import { store, useData } from '../data/store'
import { openSheet, useDerived } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { AmountInput, Field, Segmented, Toggle } from '../ui/Field'
import { AccountSelect, CategorySelect, ColorPicker, IconPicker } from '../ui/pickers'
import { Tile } from '../ui/bits'
import { Money, useMoney } from '../ui/Money'
import { focusError } from '../ui/focus'
import { toast } from '../ui/toast'
import { ACCOUNT_TYPES, accountTypeInfo, FLEX_LABEL, FREQ_LABEL, GOAL_COLORS, GROUP_LABEL, isDebtType } from '../data/defaults'
import { CURRENCIES } from '../lib/money'
import { addDays, addMonths, fmtDay, fmtOn, fmtPeriod, type ISODate } from '../lib/dates'
import { norm, uid } from '../lib/text'
import { averages, between, budgetAmount, goalMonthly, goalSaved, niceRound, recurringCurrency } from '../engine/finance'
import { transferName, transferOf, withContribution, withoutContribution, withTransfers } from '../engine/goals'
import { defaultAccount } from '../engine/parse'
import { confirmOccurrence, monthlyEquivalent } from '../engine/recurring'
import type { Freq } from '../data/types'
import { CardSheet } from './CardSheets'

/** How a window ends: closed as it was, or finished, with the id of what it saved. */
export interface Ends {
  onClose: () => void
  onDone: (savedId?: string) => void
}

const nextOrder = (items: { order: number }[]) => items.reduce((m, x) => Math.max(m, x.order), -1) + 1

function SaveBar({ onSave, label = 'Guardar', left, disabled }: { onSave?: () => void; label?: string; left?: React.ReactNode; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {left}
      <button type={onSave ? 'button' : 'submit'} className="btn btn-primary ml-auto min-w-[120px]" onClick={onSave} disabled={disabled}>
        {label}
      </button>
    </div>
  )
}

// --- Account ------------------------------------------------------------------------------

/** Credit cards have a window of their own. Their other currency is edited with the card it belongs to. */
export function AccountSheet({ account, draft, ...ends }: { account?: Account; draft?: Partial<Account> } & Ends) {
  const { accounts } = useData()
  if ((account ?? draft)?.type !== 'credit') return <PlainAccountSheet account={account} type={draft?.type} {...ends} />
  return <CardSheet account={accounts.find((a) => a.id === account?.cardOf) ?? account} draft={draft} {...ends} />
}

function PlainAccountSheet({ account, type: startType = 'checking', onClose, onDone }: { account?: Account; type?: AccountType } & Ends) {
  const data = useData()
  const { ctx, bal, today } = useDerived()
  const fid = useId()
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? startType)
  const [currency, setCurrency] = useState(account?.currency ?? ctx.s.baseCurrency)
  const [balance, setBalance] = useState<number | null>(account ? Math.abs(account.opening) : null)
  const [openingDate, setOpeningDate] = useState<ISODate>(account?.openingDate ?? today)
  const [color, setColor] = useState<ColorKey>(account?.color ?? (['blue', 'teal', 'orange', 'sky', 'pink', 'yellow', 'green'] as ColorKey[])[data.accounts.length % 7])
  const [icon, setIcon] = useState(account?.icon ?? accountTypeInfo(startType).icon)
  const [iconTouched, setIconTouched] = useState(!!account)
  const [apr, setApr] = useState(account?.apr !== undefined ? String(account.apr) : '')
  const [minPayment, setMinPayment] = useState<number | null>(account?.minPayment ?? null)
  const [dueDay, setDueDay] = useState(account?.dueDay ? String(account.dueDay) : '')
  const [tried, setTried] = useState(false)
  const debt = isDebtType(type)
  const used = account ? data.txs.some((t) => t.accountId === account.id || t.toAccountId === account.id) : false
  const nameErr = tried && !name.trim() ? 'Ponle un nombre.' : undefined

  const pickType = (t: AccountType) => {
    if (t === 'credit') {
      // Its own window, on top of this one: closing it comes back here, saving it ends both.
      const typed = { name, currency, color, opening: balance ?? 0, type: t }
      openSheet(account ? { kind: 'account', account: { ...account, ...typed, icon: accountTypeInfo(t).icon } } : { kind: 'account', draft: typed }, onDone)
      return
    }
    setType(t)
    if (!iconTouched) setIcon(accountTypeInfo(t).icon)
  }

  const save = () => {
    setTried(true)
    if (!name.trim()) return focusError()
    const info = accountTypeInfo(type)
    const aprN = Number(apr.replace(',', '.'))
    const dueN = Number(dueDay)
    const a: Account = {
      id: account?.id ?? uid(),
      name: name.trim().slice(0, 40),
      type,
      currency,
      opening: (debt ? -1 : 1) * (balance ?? 0),
      openingDate,
      color,
      icon,
      liquid: info.liquid,
      order: account?.order ?? nextOrder(data.accounts),
      createdAt: account?.createdAt ?? Date.now(),
    }
    if (account?.archived) a.archived = true
    if (debt && Number.isFinite(aprN) && aprN > 0) a.apr = Math.min(300, aprN)
    if (debt && minPayment) a.minPayment = minPayment
    if (debt && dueN >= 1 && dueN <= 31) a.dueDay = Math.round(dueN)
    store.upsert('accounts', a)
    toast(account ? 'Cuenta actualizada' : `Cuenta «${a.name}» creada`)
    onDone(a.id)
  }

  const archive = () => {
    if (!account) return
    const next: Account = { ...account, archived: !account.archived }
    if (!next.archived) delete next.archived
    store.upsert('accounts', next)
    toast(next.archived ? 'Cuenta archivada' : 'Cuenta restaurada', { action: { label: 'Deshacer', run: () => store.upsert('accounts', account) } })
    onDone()
  }
  const del = () => {
    if (!account) return
    store.remove('accounts', account.id)
    toast('Cuenta eliminada', { action: { label: 'Deshacer', run: () => store.upsert('accounts', account) } })
    onDone()
  }

  const current = account ? (bal.get(account.id) ?? 0) : 0

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={account ? 'Editar cuenta' : startType === 'loan' ? 'Nuevo préstamo' : 'Nueva cuenta'}
      footer={
        <SaveBar
          onSave={save}
          left={
            account ? (
              used ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={archive}>
                  {account.archived ? <ArchiveRestore size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}
                  {account.archived ? 'Restaurar' : 'Archivar'}
                </button>
              ) : (
                <button type="button" className="btn btn-danger btn-sm" onClick={del}>
                  <Trash2 size={16} aria-hidden="true" /> Eliminar
                </button>
              )
            ) : null
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        {account ? (
          <div className="flex items-center justify-between gap-3 rounded-[20px] bg-raised p-4">
            <div>
              <div className="eyebrow">{debt ? 'Debes hoy' : 'Saldo hoy'}</div>
              <Money cents={debt ? -current : current} currency={account.currency} className="text-[22px] font-semibold" />
            </div>
            <button type="button" className="btn btn-soft btn-sm bg-surface" onClick={() => openSheet({ kind: 'adjust', account })}>
              <Scale size={16} aria-hidden="true" /> Ajustar saldo
            </button>
          </div>
        ) : null}
        <Field label="Nombre" htmlFor={`${fid}-n`} error={nameErr}>
          <input id={`${fid}-n`} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Popular débito, Efectivo, Qik…" maxLength={40} aria-invalid={!!nameErr || undefined} autoFocus={!account} data-autofocus={!account ? '' : undefined} />
        </Field>
        <fieldset>
          <legend className="label">Tipo</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ACCOUNT_TYPES.map((t) => (
              <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => pickType(t.id)} className="chip h-auto min-h-[44px] justify-start rounded-[12px] py-2">
                <Tile icon={t.icon} color={type === t.id ? color : 'gray'} size={28} />
                <span className="whitespace-normal text-left leading-tight">{t.label}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={debt ? (account ? 'Deuda inicial' : 'Cuánto debes hoy') : account ? 'Saldo inicial' : 'Saldo actual'} htmlFor={`${fid}-b`} hint={account ? 'Para corregir el saldo de hoy usa Ajustar saldo.' : undefined}>
            <AmountInput id={`${fid}-b`} value={balance} onChange={setBalance} currency={currency} />
          </Field>
          <Field label="Moneda" htmlFor={`${fid}-c`} hint={used ? 'No se puede cambiar porque ya tiene movimientos.' : undefined}>
            <select id={`${fid}-c`} className="input" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={used}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {account ? (
          <Field label="Fecha del saldo inicial" htmlFor={`${fid}-od`}>
            <input id={`${fid}-od`} type="date" className="input" value={openingDate} max={today} onChange={(e) => e.target.value && setOpeningDate(e.target.value)} />
          </Field>
        ) : null}
        {debt ? (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Tasa anual (%)" htmlFor={`${fid}-apr`} hint="Está en tu contrato o en tu estado de cuenta.">
              <input id={`${fid}-apr`} className="input num" inputMode="decimal" value={apr} onChange={(e) => setApr(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Ej. 20" />
            </Field>
            <Field label="Cuota mensual" htmlFor={`${fid}-min`}>
              <AmountInput id={`${fid}-min`} value={minPayment} onChange={setMinPayment} currency={currency} />
            </Field>
            <Field label="Día de pago" htmlFor={`${fid}-due`}>
              <input id={`${fid}-due`} className="input num" inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="Ej. 15" />
            </Field>
          </div>
        ) : null}
        <ColorPicker value={color} onChange={setColor} />
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold">Cambiar ícono</summary>
          <div className="mt-2">
            <IconPicker
              value={icon}
              color={color}
              onChange={(v) => {
                setIcon(v)
                setIconTouched(true)
              }}
            />
          </div>
        </details>
      </div>
    </Sheet>
  )
}

// --- Adjust balance -----------------------------------------------------------------------------

export function AdjustSheet({ account, onClose, onDone }: { account: Account } & Ends) {
  const { bal, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const debt = isDebtType(account.type)
  const current = bal.get(account.id) ?? 0
  const [real, setReal] = useState<number | null>(Math.abs(current))
  const target = real === null ? null : debt ? -real : real
  const diff = target === null ? 0 : target - current
  const save = () => {
    if (target === null) return
    if (diff === 0) {
      toast('El saldo ya coincide')
      onDone()
      return
    }
    const t: Tx = { id: uid(), date: today, amount: diff, type: 'adjust', accountId: account.id, payee: 'Ajuste de saldo', source: 'manual', createdAt: Date.now() }
    store.saveTx(t)
    toast('Saldo ajustado', { action: { label: 'Deshacer', run: () => store.removeTx(t) } })
    onDone()
  }
  return (
    <Sheet open onClose={onClose} guard title={`Ajustar ${account.name}`} subtitle="Escribe lo que dice tu banco hoy. Guardamos la diferencia como un ajuste." footer={<SaveBar onSave={save} label="Ajustar" />}>
      <div className="flex flex-col gap-4">
        <Field label={debt ? 'Debes hoy' : 'Saldo real hoy'} htmlFor={`${fid}-r`}>
          <AmountInput id={`${fid}-r`} value={real} onChange={setReal} currency={account.currency} large autoFocus />
        </Field>
        <p className="text-sm text-mute" aria-live="polite">
          {diff === 0 ? 'Sin diferencia.' : `Diferencia: ${diff > 0 ? '+' : ''}${money(diff, { currency: account.currency })}`}
        </p>
      </div>
    </Sheet>
  )
}

// --- Goals -------------------------------------------------------------------------------------

const GOAL_KINDS: { id: GoalKind; label: string; icon: string }[] = [
  { id: 'emergency', label: 'Fondo de emergencia', icon: 'Umbrella' },
  { id: 'travel', label: 'Viaje', icon: 'Plane' },
  { id: 'purchase', label: 'Compra', icon: 'ShoppingBag' },
  { id: 'home', label: 'Casa', icon: 'House' },
  { id: 'education', label: 'Educación', icon: 'GraduationCap' },
  { id: 'custom', label: 'Otra', icon: 'Target' },
]

export function GoalSheet({ goal, onClose, onDone }: { goal?: Goal } & Ends) {
  const data = useData()
  // Its contributions as they are now, also those another device sent while this was open.
  const now = data.goals.find((g) => g.id === goal?.id) ?? goal
  const { ctx, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const [name, setName] = useState(goal?.name ?? '')
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? 'emergency')
  const [target, setTarget] = useState<number | null>(goal?.target ?? null)
  const [targetDate, setTargetDate] = useState<ISODate | ''>(goal?.targetDate ?? '')
  const [monthly, setMonthly] = useState<number | null>(goal?.monthly ?? null)
  const [color, setColor] = useState<ColorKey>(goal?.color ?? GOAL_COLORS[data.goals.length % GOAL_COLORS.length])
  const [icon, setIcon] = useState(goal?.icon ?? 'Umbrella')
  const [accountId, setAccountId] = useState<string | undefined>(goal?.accountId)
  const [initial, setInitial] = useState<number | null>(null)
  const [tried, setTried] = useState(false)
  const avg = averages(ctx, 3)
  const suggestedEmergency = avg.needs > 0 ? niceRound(avg.needs * 3) : 0
  const errs = { name: !name.trim() ? 'Ponle un nombre.' : '', target: !target ? 'Escribe cuánto quieres juntar.' : '' }
  const preview: Goal = {
    id: 'x',
    name,
    kind,
    target: target ?? 0,
    targetDate: targetDate || undefined,
    monthly: monthly ?? undefined,
    icon,
    color,
    contributions: goal?.contributions ?? (initial ? [{ id: 'i', date: today, amount: initial }] : []),
    order: 0,
    createdAt: 0,
  }
  const perMonth = target ? goalMonthly(preview, today) : 0

  const pickKind = (k: GoalKind) => {
    setKind(k)
    const info = GOAL_KINDS.find((g) => g.id === k)
    if (info) setIcon(info.icon)
    if (!name.trim() || GOAL_KINDS.some((g) => g.label === name)) setName(k === 'custom' ? '' : (info?.label ?? ''))
    if (k === 'emergency' && !target && suggestedEmergency) setTarget(suggestedEmergency)
  }

  const save = () => {
    setTried(true)
    if (errs.name || errs.target || !target) return focusError()
    const g: Goal = {
      id: goal?.id ?? uid(),
      name: name.trim().slice(0, 48),
      kind,
      target,
      icon,
      color,
      contributions: now ? withTransfers(now, data.txs).contributions : (initial ? [{ id: uid(8), date: today, amount: initial, note: 'Saldo inicial' }] : []),
      order: goal?.order ?? nextOrder(data.goals),
      createdAt: goal?.createdAt ?? Date.now(),
    }
    if (targetDate) g.targetDate = targetDate
    if (monthly) g.monthly = monthly
    if (accountId) g.accountId = accountId
    if (goal?.archived) g.archived = true
    if (now?.dropped?.length) g.dropped = now.dropped
    store.upsert('goals', g)
    toast(goal ? 'Meta actualizada' : 'Meta creada')
    onDone()
  }
  const archive = () => {
    if (!now) return
    const next: Goal = { ...now, archived: !now.archived }
    if (!next.archived) delete next.archived
    store.upsert('goals', next)
    toast(next.archived ? 'Meta archivada' : 'Meta restaurada', { action: { label: 'Deshacer', run: () => store.upsert('goals', now) } })
    onDone()
  }
  const del = () => {
    if (!now) return
    store.remove('goals', now.id)
    toast('Meta eliminada', { action: { label: 'Deshacer', run: () => store.upsert('goals', now) } })
    onDone()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={goal ? 'Editar meta' : 'Nueva meta'}
      footer={
        <SaveBar
          onSave={save}
          left={
            goal ? (
              <>
                <button type="button" className="btn btn-ghost btn-sm" onClick={archive}>
                  {goal.archived ? 'Restaurar' : 'Archivar'}
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={del} aria-label="Eliminar meta">
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </>
            ) : null
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        <fieldset>
          <legend className="label">¿Para qué ahorras?</legend>
          <div className="flex flex-wrap gap-2">
            {GOAL_KINDS.map((k) => (
              <button key={k.id} type="button" className="chip" aria-pressed={kind === k.id} onClick={() => pickKind(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label="Nombre" htmlFor={`${fid}-n`} error={tried ? errs.name : undefined}>
          <input id={`${fid}-n`} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Viaje a Samaná…" maxLength={48} aria-invalid={(tried && !!errs.name) || undefined} />
        </Field>
        <Field
          label="Meta"
          htmlFor={`${fid}-t`}
          error={tried ? errs.target : undefined}
          hint={
            kind === 'emergency' && suggestedEmergency ? (
              <span>
                Sugerido: 3 meses de tus gastos básicos ({money(suggestedEmergency)}).{' '}
                <button type="button" className="link" onClick={() => setTarget(suggestedEmergency)}>
                  Usar
                </button>
              </span>
            ) : undefined
          }
        >
          <AmountInput id={`${fid}-t`} value={target} onChange={setTarget} large ariaInvalid={tried && !!errs.target} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Fecha objetivo (opcional)" htmlFor={`${fid}-d`}>
            <input id={`${fid}-d`} type="date" className="input" value={targetDate} min={addDays(today, 1)} onChange={(e) => setTargetDate(e.target.value)} />
          </Field>
          <Field label="Aporte mensual (opcional)" htmlFor={`${fid}-m`} hint={perMonth && !monthly ? `Necesitas ${money(perMonth)} al mes para llegar.` : undefined}>
            <AmountInput id={`${fid}-m`} value={monthly} onChange={setMonthly} />
          </Field>
        </div>
        {!goal ? (
          <Field label="Ya tengo ahorrado (opcional)" htmlFor={`${fid}-i`}>
            <AmountInput id={`${fid}-i`} value={initial} onChange={setInitial} />
          </Field>
        ) : null}
        <Field label="Cuenta donde la guardas (opcional)" htmlFor={`${fid}-a`} hint="Así puedes mover dinero a esa cuenta al aportar.">
          <AccountSelect id={`${fid}-a`} value={accountId} onChange={setAccountId} accounts={data.accounts.filter((a) => !isDebtType(a.type))} allowNone noneLabel="Sin cuenta" />
        </Field>
        <ColorPicker value={color} onChange={setColor} />
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold">Cambiar ícono</summary>
          <div className="mt-2">
            <IconPicker value={icon} color={color} onChange={setIcon} />
          </div>
        </details>
      </div>
    </Sheet>
  )
}

const HISTORY = 5

export function ContributeSheet({ goal: opened, onClose, onDone }: { goal: Goal } & Ends) {
  const data = useData()
  // As it is now: contributions can be taken out of it from here.
  const goal = data.goals.find((g) => g.id === opened.id) ?? opened
  const { ctx, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const saved = goalSaved(goal)
  const [dir, setDir] = useState<'in' | 'out'>('in')
  const [amount, setAmount] = useState<number | null>(goalMonthly(goal, today) || null)
  const [date, setDate] = useState<ISODate>(today)
  const [note, setNote] = useState('')
  // Money moves only between accounts whose exchange rate is known.
  const known = (a: Account) => a.currency === ctx.s.baseCurrency || !!ctx.s.rates[a.currency]
  const its = ctx.acc.get(goal.accountId ?? '')
  const linked = its && known(its) ? its : undefined
  const sources = data.accounts.filter((a) => !a.archived && a.liquid && a.id !== goal.accountId && known(a))
  const [fromId, setFromId] = useState<string | undefined>(linked ? sources[0]?.id : undefined)
  const [tried, setTried] = useState(false)
  const [all, setAll] = useState(false)
  const err = !amount ? 'Escribe un monto.' : dir === 'out' && amount > saved ? `Solo hay ${money(saved)} en esta meta.` : ''
  const other = ctx.acc.get(fromId ?? '')
  // The goal is counted in the main currency; each account moves its own.
  const moved = (cur: string) => between(ctx, amount ?? 0, ctx.s.baseCurrency, cur)
  const history = [...goal.contributions].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.at ?? 0) - (a.at ?? 0)))
  const latest = () => store.data.goals.find((g) => g.id === goal.id) ?? goal

  const save = () => {
    setTried(true)
    if (err || !amount) return focusError()
    const signed = dir === 'in' ? amount : -amount
    let tx: Tx | undefined
    if (linked && other) {
      const [out, into] = dir === 'in' ? [other, linked] : [linked, other]
      tx = { id: uid(), date, amount: moved(out.currency), type: 'transfer', accountId: out.id, toAccountId: into.id, payee: transferName(goal, dir === 'out'), source: 'manual', createdAt: Date.now() }
      if (into.currency !== out.currency) tx.toAmount = moved(into.currency)
    }
    const next = withContribution(goal, { date, amount: signed, ...(note.trim() ? { note: note.trim().slice(0, 120) } : {}), ...(tx ? { txId: tx.id } : {}) })
    const added = next.contributions[next.contributions.length - 1].id
    store.bulk({ lists: [{ kind: 'goals', item: next }], txs: tx ? [tx] : [] })
    const done = saved < goal.target && saved + signed >= goal.target
    toast(done ? `¡Completaste «${goal.name}»!` : dir === 'in' ? `Aportaste ${money(amount)}` : `Retiraste ${money(amount)}`, {
      action: { label: 'Deshacer', run: () => store.bulk({ lists: [{ kind: 'goals', item: withoutContribution(latest(), added) }], removeTxs: tx ? [tx] : [] }) },
    })
    onDone()
  }

  const drop = ({ id, ...c }: Contribution) => {
    const t = transferOf(data.txs, goal, { id, ...c })
    store.bulk({ lists: [{ kind: 'goals', item: withoutContribution(goal, id) }], removeTxs: t ? [t] : [] })
    toast(`${c.amount < 0 ? 'Retiro' : 'Aporte'} eliminado${t ? ', y su transferencia' : ''}`, {
      action: { label: 'Deshacer', run: () => store.bulk({ lists: [{ kind: 'goals', item: withContribution(latest(), c) }], txs: t ? [t] : [] }) },
    })
  }

  return (
    <Sheet open onClose={onClose} guard title={goal.name} subtitle={`${money(saved)} de ${money(goal.target)}`} footer={<SaveBar onSave={save} label={dir === 'in' ? 'Aportar' : 'Retirar'} />}>
      <div className="flex flex-col gap-4">
        <Segmented<'in' | 'out'>
          label="Tipo"
          value={dir}
          onChange={setDir}
          options={[
            { value: 'in', label: 'Aportar' },
            { value: 'out', label: 'Retirar' },
          ]}
        />
        <Field label="Monto" htmlFor={`${fid}-a`} error={tried ? err : undefined}>
          <AmountInput id={`${fid}-a`} value={amount} onChange={setAmount} large autoFocus ariaInvalid={tried && !!err} />
        </Field>
        {linked ? (
          <Field
            label={dir === 'in' ? `Mover desde (a ${linked.name})` : `Regresar a (desde ${linked.name})`}
            htmlFor={`${fid}-f`}
            hint={
              other && amount && other.currency !== ctx.s.baseCurrency
                ? `${dir === 'in' ? 'Salen' : 'Llegan'} ${money(moved(other.currency), { currency: other.currency })}, a la tasa que tienes en Ajustes.`
                : 'Registra la transferencia entre tus cuentas al mismo tiempo.'
            }
          >
            <AccountSelect id={`${fid}-f`} value={fromId} onChange={setFromId} accounts={sources} allowNone noneLabel="No registrar transferencia" />
          </Field>
        ) : null}
        <div className="grid grid-cols-2 gap-4">
          <Field label="Fecha" htmlFor={`${fid}-d`}>
            <input id={`${fid}-d`} type="date" className="input" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Field>
          <Field label="Nota" htmlFor={`${fid}-n`}>
            <input id={`${fid}-n`} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
          </Field>
        </div>
        {history.length ? (
          <section aria-labelledby={`${fid}-h`}>
            <h3 id={`${fid}-h`} className="label mb-0">
              Historial
            </h3>
            <ul className="divide-y divide-divider">
              {(all ? history : history.slice(0, HISTORY)).map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 py-1 text-mute">
                    {fmtDay(c.date, ctx.s.locale)}
                    {c.note ? ` · ${c.note}` : ''}
                  </span>
                  <Money cents={c.amount} sign tone={c.amount < 0 ? 'neg' : 'none'} />
                  <button type="button" className="icon-btn -mr-3 text-mute hover:text-neg" onClick={() => drop(c)} aria-label={`Eliminar ${c.amount < 0 ? 'el retiro' : 'el aporte'} de ${money(Math.abs(c.amount))} del ${fmtDay(c.date, ctx.s.locale)}`}>
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {history.length > HISTORY && !all ? (
              <button type="button" className="link mt-2 text-sm" onClick={() => setAll(true)}>
                Ver los {history.length}
              </button>
            ) : null}
          </section>
        ) : null}
      </div>
    </Sheet>
  )
}

// --- Recurring ---------------------------------------------------------------------------------

const FREQS = Object.keys(FREQ_LABEL) as Freq[]

/** Records a scheduled payment as it really was: another amount, another day or another account. */
export function ConfirmSheet({ rec, onClose, onDone }: { rec: Recurring } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const income = rec.type === 'income'
  const planned = recurringCurrency(ctx, rec)
  const [accountId, setAccountId] = useState<string | undefined>(rec.accountId && ctx.acc.has(rec.accountId) ? rec.accountId : defaultAccount(data, today, rec.type))
  const acc = ctx.acc.get(accountId ?? '')
  const currency = acc?.currency ?? planned
  const usual = between(ctx, rec.amount, planned, currency)
  // Until an amount is typed, it is the usual one in the currency of the account chosen.
  const [typed, setTyped] = useState<number | null | undefined>()
  const amount = typed === undefined ? usual : typed
  // Paid ahead of time, it was today.
  const [date, setDate] = useState<ISODate>(rec.nextDate < today ? rec.nextDate : today)
  // A subscription that charges something else has changed its price; a bill like the power just varies.
  const [stays, setStays] = useState(rec.subscription)
  const [tried, setTried] = useState(false)
  const errs = { amount: !amount || amount <= 0 ? 'Escribe un monto mayor que cero.' : '', account: !acc ? 'Elige una cuenta.' : '' }
  const changed = !!amount && amount !== usual

  const save = () => {
    setTried(true)
    if (errs.amount || errs.account || !amount || !acc) return focusError()
    const { tx, next } = confirmOccurrence(rec, rec.nextDate, changed && stays ? between(ctx, amount, currency, planned) : rec.amount, acc.id)
    tx.amount = amount
    tx.date = date
    store.bulk({ txs: [tx], lists: [{ kind: 'recurring', item: next }] })
    toast(`${rec.name} registrado`, { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: [tx], lists: [{ kind: 'recurring', item: rec }] }) } })
    onDone(tx.id)
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={income ? '¿Cuánto llegó?' : '¿Cuánto pagaste?'}
      subtitle={`${rec.name} · ${money(usual, { currency })} ${income ? 'esperados para' : 'programados para'} ${fmtOn(rec.nextDate, ctx.s.locale, today)}`}
      footer={<SaveBar onSave={save} label="Registrar" />}
    >
      <div className="flex flex-col gap-4">
        <Field label="Monto" htmlFor={`${fid}-a`} error={tried ? errs.amount : undefined}>
          <AmountInput id={`${fid}-a`} value={amount} onChange={setTyped} currency={currency} large autoFocus ariaInvalid={tried && !!errs.amount} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Fecha" htmlFor={`${fid}-d`}>
            <input id={`${fid}-d`} type="date" className="input" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Field>
          <Field label={income ? 'Llegó a' : 'Salió de'} htmlFor={`${fid}-acc`} error={tried ? errs.account : undefined}>
            <AccountSelect id={`${fid}-acc`} value={accountId} onChange={setAccountId} accounts={data.accounts} noneLabel="Elige una cuenta" ariaInvalid={tried && !!errs.account} />
          </Field>
        </div>
        {changed ? (
          <Toggle
            checked={stays}
            onChange={setStays}
            label="Usar este monto desde ahora"
            description={stays ? 'Los próximos se esperarán con este monto.' : `Es solo por esta vez: el próximo se espera en ${money(usual, { currency })}.`}
          />
        ) : null}
      </div>
    </Sheet>
  )
}

export function RecurringSheet({ rec, draft, onClose, onDone }: { rec?: Recurring; draft?: Partial<Recurring> } & Ends) {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const src = rec ?? draft ?? {}
  const [name, setName] = useState(src.name ?? '')
  const [type, setType] = useState<'expense' | 'income'>(src.type ?? 'expense')
  const [amount, setAmount] = useState<number | null>(src.amount ?? null)
  const [freq, setFreq] = useState<Freq>(src.freq ?? 'monthly')
  const [nextDate, setNextDate] = useState<ISODate>(src.nextDate ?? addMonths(today, 0))
  const [accountId, setAccountId] = useState<string | undefined>(src.accountId ?? data.accounts.find((a) => !a.archived && a.liquid)?.id)
  const [categoryId, setCategoryId] = useState<string | undefined>(src.categoryId ?? (src.type === 'income' ? 'salario' : undefined))
  const [subscription, setSubscription] = useState(src.subscription ?? false)
  const [trialEnds, setTrialEnds] = useState<ISODate | ''>(src.trialEnds ?? '')
  const [remindDays, setRemindDays] = useState(src.remindDays ?? 2)
  const [active, setActive] = useState(src.active ?? true)
  const [tried, setTried] = useState(false)
  const errs = { name: !name.trim() ? 'Ponle un nombre.' : '', amount: !amount ? 'Escribe el monto.' : '' }
  const monthlyEq = amount ? monthlyEquivalent({ amount, freq } as Recurring) : 0
  // The amount is in the currency of the account it goes through.
  const currency = ctx.acc.get(accountId ?? '')?.currency ?? ctx.s.baseCurrency

  const save = () => {
    setTried(true)
    if (errs.name || errs.amount || !amount) return focusError()
    const history = rec?.history?.length ? [...rec.history] : [{ date: today, amount }]
    if (rec && rec.amount !== amount) history.push({ date: today, amount })
    const r: Recurring = {
      id: rec?.id ?? uid(),
      name: name.trim().slice(0, 48),
      type,
      amount,
      freq,
      nextDate,
      subscription: type === 'expense' && subscription,
      history: history.slice(-12),
      active,
      remindDays,
      createdAt: rec?.createdAt ?? Date.now(),
    }
    if (accountId) r.accountId = accountId
    if (categoryId) r.categoryId = categoryId
    if (r.subscription && trialEnds) r.trialEnds = trialEnds
    store.upsert('recurring', r)
    toast(rec ? 'Cambios guardados' : type === 'income' ? 'Ingreso fijo agregado' : subscription ? 'Suscripción agregada' : 'Pago fijo agregado')
    onDone()
  }
  const del = () => {
    if (!rec) return
    store.remove('recurring', rec.id)
    toast('Eliminado', { action: { label: 'Deshacer', run: () => store.upsert('recurring', rec) } })
    onDone()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={rec ? 'Editar recurrente' : type === 'income' ? 'Nuevo ingreso fijo' : 'Nuevo pago fijo'}
      footer={
        <SaveBar
          onSave={save}
          left={
            rec ? (
              <button type="button" className="btn btn-danger btn-sm" onClick={del}>
                <Trash2 size={16} aria-hidden="true" /> Eliminar
              </button>
            ) : null
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        {rec?.active ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[16px] bg-sunken p-3.5">
            <p className="text-sm">
              {rec.type === 'income' ? 'El próximo depósito es' : 'El próximo pago es'} <span className="font-semibold">{fmtOn(rec.nextDate, ctx.s.locale, today)}</span>.
            </p>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'confirm', rec }, () => onDone())}>
              {rec.type === 'income' ? 'Ya llegó' : 'Ya lo pagué'}
            </button>
          </div>
        ) : null}
        <Segmented<'expense' | 'income'>
          label="Tipo"
          value={type}
          onChange={(v) => {
            setType(v)
            setCategoryId(v === 'income' ? 'salario' : undefined)
          }}
          options={[
            { value: 'expense', label: 'Pago o suscripción' },
            { value: 'income', label: 'Ingreso' },
          ]}
        />
        <Field label="Nombre" htmlFor={`${fid}-n`} error={tried ? errs.name : undefined}>
          <input id={`${fid}-n`} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'income' ? 'Ej. Nómina' : 'Ej. Netflix, alquiler, luz'} maxLength={48} aria-invalid={(tried && !!errs.name) || undefined} autoFocus={!rec && !draft} data-autofocus={!rec && !draft ? '' : undefined} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Monto" htmlFor={`${fid}-a`} error={tried ? errs.amount : undefined} hint={monthlyEq && freq !== 'monthly' ? `≈ ${money(monthlyEq, { currency })} al mes` : undefined}>
            <AmountInput id={`${fid}-a`} value={amount} onChange={setAmount} currency={currency} ariaInvalid={tried && !!errs.amount} />
          </Field>
          <Field label="Frecuencia" htmlFor={`${fid}-f`}>
            <select id={`${fid}-f`} className="input" value={freq} onChange={(e) => setFreq(e.target.value as Freq)}>
              {FREQS.map((f) => (
                <option key={f} value={f}>
                  {FREQ_LABEL[f]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={type === 'income' ? 'Próximo depósito' : 'Próximo cobro'} htmlFor={`${fid}-d`}>
            <input id={`${fid}-d`} type="date" className="input" value={nextDate} onChange={(e) => e.target.value && setNextDate(e.target.value)} />
          </Field>
          <Field label="Cuenta" htmlFor={`${fid}-acc`}>
            <AccountSelect id={`${fid}-acc`} value={accountId} onChange={setAccountId} accounts={data.accounts} allowNone noneLabel="Sin cuenta" />
          </Field>
        </div>
        <Field label="Categoría" htmlFor={`${fid}-c`}>
          <CategorySelect id={`${fid}-c`} value={categoryId} onChange={setCategoryId} categories={data.categories} kind={type} allowNone />
        </Field>
        {type === 'expense' ? (
          <>
            <Toggle checked={subscription} onChange={setSubscription} label="Es una suscripción" description="Streaming, apps, gimnasio… Te avisamos si sube de precio." />
            {subscription ? (
              <Field label="Fin de la prueba gratis (opcional)" htmlFor={`${fid}-tr`} hint="Te recordamos antes de que empiecen a cobrarte.">
                <input id={`${fid}-tr`} type="date" className="input" value={trialEnds} onChange={(e) => setTrialEnds(e.target.value)} />
              </Field>
            ) : null}
          </>
        ) : null}
        <Field label="Avisarme" htmlFor={`${fid}-r`} hint="El aviso sale en Inicio cuando abres Caudal.">
          <select id={`${fid}-r`} className="input" value={remindDays} onChange={(e) => setRemindDays(Number(e.target.value))}>
            <option value={0}>El mismo día</option>
            <option value={1}>1 día antes</option>
            <option value={2}>2 días antes</option>
            <option value={3}>3 días antes</option>
            <option value={7}>1 semana antes</option>
          </select>
        </Field>
        {rec ? <Toggle checked={active} onChange={setActive} label="Activo" description="Desactívalo si lo cancelaste; el historial se queda." /> : null}
        {rec && rec.history.length > 1 ? (
          <div>
            <div className="label">Historial de precio</div>
            <ul className="divide-y divide-divider text-sm">
              {[...rec.history].reverse().map((h, i) => (
                <li key={`${h.date}-${i}`} className="flex justify-between py-2">
                  <span className="text-mute">{fmtDay(h.date, ctx.s.locale, true)}</span>
                  <span className="num">{money(h.amount, { currency })}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Sheet>
  )
}

// --- Budget for one category -------------------------------------------------------------------

export function BudgetSheet({ categoryId, onClose, onDone }: { categoryId: string } & Ends) {
  const data = useData()
  const { ctx, lines } = useDerived()
  const money = useMoney()
  const fid = useId()
  const cat = ctx.cat.get(categoryId)
  const b = data.budgets[categoryId]
  const key = ctx.period.key
  const avg = averages(ctx, 3).byCat.get(categoryId) ?? 0
  const line = lines.find((l) => l.cat.id === categoryId)
  const [amount, setAmount] = useState<number | null>(b ? budgetAmount(b, key) : avg ? niceRound(avg) : null)
  const [onlyThis, setOnlyThis] = useState(!!b?.overrides?.[key])
  const [rollover, setRollover] = useState(b?.rollover ?? false)
  if (!cat) return null

  const save = () => {
    const prev = b
    let next: Budget
    if (onlyThis && b) {
      next = { ...b, overrides: { ...(b.overrides ?? {}), [key]: amount ?? 0 } }
    } else {
      next = { categoryId, amount: amount ?? 0 }
      if (b?.overrides) {
        const o = { ...b.overrides }
        delete o[key]
        if (Object.keys(o).length) next.overrides = o
      }
    }
    if (rollover) next.rollover = true
    store.upsert('budgets', next)
    toast('Presupuesto guardado', { action: { label: 'Deshacer', run: () => (prev ? store.upsert('budgets', prev) : store.remove('budgets', categoryId)) } })
    onDone()
  }
  const del = () => {
    if (!b) return
    store.remove('budgets', categoryId)
    toast('Presupuesto quitado', { action: { label: 'Deshacer', run: () => store.upsert('budgets', b) } })
    onDone()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={cat.name}
      subtitle={`Presupuesto · ${fmtPeriod(ctx.period, ctx.s.locale, ctx.s.startDay)}`}
      footer={
        <SaveBar
          onSave={save}
          left={
            b ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={del}>
                Quitar límite
              </button>
            ) : null
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-[12px] bg-raised p-3">
            <div className="eyebrow">Llevas</div>
            <Money cents={line?.spent ?? 0} className="text-lg font-semibold" />
          </div>
          <div className="rounded-[12px] bg-raised p-3">
            <div className="eyebrow">Promedio mensual</div>
            <Money cents={avg} className="text-lg font-semibold" />
          </div>
        </div>
        <Field
          label="Límite mensual"
          htmlFor={`${fid}-a`}
          hint={
            avg ? (
              <span>
                Sugerido según tus últimos meses: {money(niceRound(avg))}.{' '}
                <button type="button" className="link" onClick={() => setAmount(niceRound(avg))}>
                  Usar
                </button>
              </span>
            ) : undefined
          }
        >
          <AmountInput id={`${fid}-a`} value={amount} onChange={setAmount} large autoFocus />
        </Field>
        {b ? <Toggle checked={onlyThis} onChange={setOnlyThis} label="Solo este periodo" description="Útil para meses con gastos especiales." /> : null}
        <Toggle checked={rollover} onChange={setRollover} label="Acumular sobrante" description="Lo que no gastes pasa al siguiente periodo (y lo que te pases se descuenta)." />
      </div>
    </Sheet>
  )
}

// --- Category --------------------------------------------------------------------------------------

export function CategorySheet({ category, draft, onClose, onDone }: { category?: Category; draft?: Partial<Category> } & Ends) {
  const data = useData()
  const fid = useId()
  const [name, setName] = useState(category?.name ?? '')
  const [kind, setKind] = useState<'expense' | 'income'>(category?.kind ?? draft?.kind ?? 'expense')
  const [businessId, setBusinessId] = useState<string | undefined>(category?.businessId ?? draft?.businessId)
  const businesses = data.businesses.filter((b) => !b.archived || b.id === businessId)
  const biz = businessId ? data.businesses.find((b) => b.id === businessId) : undefined
  const [group, setGroup] = useState<Category['group']>(category?.group ?? 'wants')
  const [flex, setFlex] = useState<Category['flex']>(category?.flex ?? 'flexible')
  const [icon, setIcon] = useState(category?.icon ?? (draft?.businessId ? data.businesses.find((b) => b.id === draft.businessId)?.icon : undefined) ?? 'Tags')
  const [color, setColor] = useState<ColorKey>(category?.color ?? (draft?.businessId ? data.businesses.find((b) => b.id === draft.businessId)?.color : undefined) ?? 'blue')
  const [tried, setTried] = useState(false)
  const dupe = data.categories.some((c) => c.id !== category?.id && c.kind === kind && norm(c.name) === norm(name))
  const err = !name.trim() ? 'Ponle un nombre.' : dupe ? 'Ya tienes una categoría con ese nombre.' : ''
  const rules = category ? data.rules.filter((r) => r.categoryId === category.id) : []

  const save = () => {
    setTried(true)
    if (err) return focusError()
    store.ensureCategories()
    const slug = norm(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'cat'
    const c: Category = {
      id: category?.id ?? `${slug}-${uid(4)}`,
      name: name.trim().slice(0, 32),
      kind,
      group: kind === 'income' ? 'income' : group === 'income' ? 'wants' : group,
      flex: kind === 'income' ? 'fixed' : flex,
      icon,
      color,
      order: category?.order ?? nextOrder(data.categories),
    }
    if (category?.archived) c.archived = true
    if (biz) c.businessId = biz.id
    store.upsert('categories', c)
    toast(category ? 'Categoría actualizada' : 'Categoría creada')
    onDone()
  }
  const archive = () => {
    if (!category) return
    store.ensureCategories()
    const next: Category = { ...category, archived: !category.archived }
    if (!next.archived) delete next.archived
    store.upsert('categories', next)
    toast(next.archived ? 'Categoría archivada' : 'Categoría restaurada', { action: { label: 'Deshacer', run: () => store.upsert('categories', category) } })
    onDone()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={category ? 'Editar categoría' : 'Nueva categoría'}
      footer={
        <SaveBar
          onSave={save}
          left={
            category ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={archive}>
                {category.archived ? 'Restaurar' : 'Archivar'}
              </button>
            ) : null
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        {!category ? (
          <Segmented<'expense' | 'income'>
            label="Tipo"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'expense', label: 'Gasto' },
              { value: 'income', label: 'Ingreso' },
            ]}
          />
        ) : null}
        <Field label="Nombre" htmlFor={`${fid}-n`} error={tried ? err : undefined}>
          <input id={`${fid}-n`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} aria-invalid={(tried && !!err) || undefined} autoFocus={!category} data-autofocus={!category ? '' : undefined} />
        </Field>
        {businesses.length ? (
          <Field label="Negocio" htmlFor={`${fid}-b`} hint={biz ? `Lo que ${kind === 'income' ? 'entre' : 'salga'} aquí cuenta en ${biz.name}, no en tu presupuesto personal.` : 'Elige un negocio si esta categoría es de uno de ellos.'}>
            <select id={`${fid}-b`} className="input" value={businessId ?? ''} onChange={(e) => setBusinessId(e.target.value || undefined)}>
              <option value="">Ninguno: es personal</option>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {kind === 'expense' && !biz ? (
          <>
            <fieldset>
              <legend className="label">Grupo (para el método 50/30/20)</legend>
              <div className="flex flex-wrap gap-2">
                {(['needs', 'wants', 'savings'] as const).map((g) => (
                  <button key={g} type="button" className="chip" aria-pressed={group === g} onClick={() => setGroup(g)}>
                    {GROUP_LABEL[g]}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="label">Cómo se comporta</legend>
              <div className="flex flex-wrap gap-2">
                {(['fixed', 'flexible', 'nonmonthly'] as const).map((f) => (
                  <button key={f} type="button" className="chip" aria-pressed={flex === f} onClick={() => setFlex(f)}>
                    {FLEX_LABEL[f]}
                  </button>
                ))}
              </div>
              <p className="hint mt-1.5">Los fijos se apartan solos en «Disponible hoy»; los flexibles comparten tu límite del mes.</p>
            </fieldset>
          </>
        ) : null}
        <ColorPicker value={color} onChange={setColor} />
        <IconPicker value={icon} color={color} onChange={setIcon} />
        {rules.length ? (
          <div>
            <div className="label">Reglas</div>
            <ul className="flex flex-wrap gap-2">
              {rules.map((r) => (
                <li key={r.id} className="badge">
                  «{r.match}»
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Sheet>
  )
}

// --- Business --------------------------------------------------------------------------------------

const BIZ_COLORS: ColorKey[] = ['teal', 'orange', 'sky', 'yellow', 'green', 'pink', 'blue']

export function BusinessSheet({ business, onClose, onDone }: { business?: Business } & Ends) {
  const data = useData()
  const fid = useId()
  const [name, setName] = useState(business?.name ?? '')
  const [icon, setIcon] = useState(business?.icon ?? 'Store')
  const [color, setColor] = useState<ColorKey>(business?.color ?? BIZ_COLORS[data.businesses.length % BIZ_COLORS.length])
  const [tried, setTried] = useState(false)
  const dupe = data.businesses.some((b) => b.id !== business?.id && norm(b.name) === norm(name))
  const err = !name.trim() ? 'Ponle un nombre.' : dupe ? 'Ya tienes un negocio con ese nombre.' : ''
  const mine = business ? data.categories.filter((c) => c.businessId === business.id) : []
  const ids = new Set(mine.map((c) => c.id))
  // Once money went through it, it stays: archive it instead.
  const used = !!business && (data.txs.some((t) => (t.categoryId && ids.has(t.categoryId)) || t.splits?.some((p) => ids.has(p.categoryId))) || [...data.recurring, ...data.receivables, ...data.clients].some((r) => r.categoryId && ids.has(r.categoryId)))

  const save = () => {
    setTried(true)
    if (err) return focusError()
    store.ensureCategories()
    const cats = store.data.categories
    const clean = name.trim().slice(0, 32)
    const b: Business = { id: business?.id ?? `biz-${uid(6)}`, name: clean, icon, color, order: business?.order ?? nextOrder(data.businesses), createdAt: business?.createdAt ?? Date.now() }
    if (business?.archived) b.archived = true
    const lists: { kind: ListDoc; item: unknown }[] = [{ kind: 'businesses', item: b }]
    const taken = (c: Pick<Category, 'id' | 'kind'>, n: string) => cats.some((o) => o.id !== c.id && o.kind === c.kind && norm(o.name) === norm(n))
    if (!business) {
      // Its money needs a home: one category for what it brings in and one for what it costs, in its name.
      // A category you already had with that name joins the business instead.
      let order = nextOrder(cats)
      const slug = norm(clean).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'negocio'
      for (const kind of ['income', 'expense'] as const) {
        const same = cats.find((c) => c.kind === kind && !c.businessId && norm(c.name) === norm(clean))
        if (same) {
          const next: Category = { ...same, businessId: b.id }
          delete next.archived
          lists.push({ kind: 'categories', item: next })
        } else {
          const c: Category = { id: `${slug}-${uid(4)}`, name: clean, kind, group: kind === 'income' ? 'income' : 'needs', flex: 'flexible', icon, color, order: order++, businessId: b.id }
          lists.push({ kind: 'categories', item: c })
        }
      }
    } else {
      // Its categories that share its name and look change with it.
      for (const c of mine) {
        const next: Category = { ...c }
        if (norm(c.name) === norm(business.name) && !taken(c, clean)) next.name = clean
        if (c.icon === business.icon) next.icon = icon
        if (c.color === business.color) next.color = color
        if (next.name !== c.name || next.icon !== c.icon || next.color !== c.color) lists.push({ kind: 'categories', item: next })
      }
    }
    store.bulk({ lists })
    toast(business ? 'Negocio actualizado' : 'Negocio creado')
    onDone()
  }
  const archive = () => {
    if (!business) return
    const on = !business.archived
    const flip = <T extends { archived?: boolean }>(x: T): T => {
      const n = { ...x }
      if (on) n.archived = true
      else delete n.archived
      return n
    }
    // Its categories leave the lists with it, and come back with it.
    store.bulk({ lists: [{ kind: 'businesses', item: flip(business) }, ...mine.map((c) => ({ kind: 'categories' as const, item: flip(c) }))] })
    toast(on ? 'Negocio archivado' : 'Negocio restaurado', { action: { label: 'Deshacer', run: () => store.bulk({ lists: [{ kind: 'businesses', item: business }, ...mine.map((c) => ({ kind: 'categories' as const, item: c }))] }) } })
    onDone()
  }
  const del = () => {
    if (!business || used) return
    const rules = data.rules.filter((r) => ids.has(r.categoryId))
    const budgets = Object.values(data.budgets).filter((x) => ids.has(x.categoryId))
    store.bulk({
      removes: [
        { kind: 'businesses', id: business.id },
        ...mine.map((c) => ({ kind: 'categories' as const, id: c.id })),
        ...rules.map((r) => ({ kind: 'rules' as const, id: r.id })),
        ...budgets.map((x) => ({ kind: 'budgets' as const, id: x.categoryId })),
      ],
    })
    toast('Negocio eliminado', {
      action: {
        label: 'Deshacer',
        run: () => store.bulk({ lists: [{ kind: 'businesses', item: business }, ...mine.map((c) => ({ kind: 'categories' as const, item: c })), ...rules.map((r) => ({ kind: 'rules' as const, item: r })), ...budgets.map((x) => ({ kind: 'budgets' as const, item: x }))] }),
      },
    })
    onDone()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title={business ? 'Editar negocio' : 'Nuevo negocio'}
      footer={
        <SaveBar
          onSave={save}
          label={business ? 'Guardar' : 'Crear negocio'}
          left={
            business ? (
              <>
                <button type="button" className="btn btn-ghost btn-sm" onClick={archive}>
                  {business.archived ? 'Restaurar' : 'Archivar'}
                </button>
                {!used ? (
                  <button type="button" className="btn btn-danger btn-sm" onClick={del} aria-label="Eliminar negocio">
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                ) : null}
              </>
            ) : null
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Nombre" htmlFor={`${fid}-n`} error={tried ? err : undefined} hint="Por ejemplo: Pollos, Colmado o Páginas web.">
          <input id={`${fid}-n`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} aria-invalid={(tried && !!err) || undefined} autoFocus={!business} data-autofocus={!business ? '' : undefined} autoComplete="off" />
        </Field>
        <ColorPicker value={color} onChange={setColor} />
        <IconPicker value={icon} color={color} onChange={setIcon} />
        {business ? (
          mine.length ? (
            <div>
              <div className="label">Sus categorías</div>
              <ul className="flex flex-wrap gap-2">
                {mine.map((c) => (
                  <li key={c.id} className="badge">
                    {c.name} · {c.kind === 'income' ? 'ingreso' : 'gasto'}
                    {c.archived ? ' · archivada' : ''}
                  </li>
                ))}
              </ul>
              {used && !business.archived ? <p className="hint mt-1.5">Ya tiene movimientos: si lo cierras, archívalo y su historial se queda.</p> : null}
            </div>
          ) : null
        ) : (
          <p className="hint">Le creamos dos categorías con su nombre: una para lo que entra y otra para lo que gasta. Luego puedes agregarle más.</p>
        )}
      </div>
    </Sheet>
  )
}
