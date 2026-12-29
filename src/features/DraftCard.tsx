import { useId, type ReactNode } from 'react'
import { Check, ChevronDown, CircleCheck, TriangleAlert } from 'lucide-react'
import type { AppData, Settings } from '../data/types'
import { isDebtType } from '../data/defaults'
import { feesPaid } from '../engine/clients'
import { withClients } from '../engine/parse'
import { isUnpaid, lacksRate, moveTo, turnInto, whatIs, type Effect, type Entry, type What } from '../engine/entries'
import { isOwed, knownPeople, samePerson } from '../engine/owed'
import { diffDays, fmtOn, fmtRelDay, type ISODate } from '../lib/dates'
import { currencyWord } from '../lib/money'
import { useAmountText } from '../ui/Field'
import { Tile } from '../ui/bits'
import { useMoney } from '../ui/Money'
import { CategoryOptions } from '../ui/pickers'
import { PARTS } from './TxSheet'

/** One line of the quick entry, waiting to be saved. */
export interface CapDraft extends Entry {
  key: string
  include: boolean
  dup: boolean
  /** Who it may be paying for: kept when you say it does not. */
  payer?: string
  /** Saved already, from the full form. */
  saved?: boolean
  items?: { name: string; amount: number }[]
}

const WHAT: Record<What, string> = { expense: 'Gasto', income: 'Ingreso', transfer: 'Transferencia', sale: 'Venta fiada', loan: 'Presté dinero' }
const NO_ACCOUNT = 'No sale de tus cuentas'

/** The calendar, also when the click lands on the text of a date field (a computer only opens it from the icon). */
function openPicker(el: HTMLInputElement) {
  try {
    el.showPicker()
  } catch {
    /* the browser opens it on its own */
  }
}

/** A list in a chip as wide as what is chosen. The device's own list lies over it, invisible. */
function PickChip({ label, value, text, onChange, children }: { label: string; value: string; text: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <span className="chip relative max-w-full gap-1 pr-2.5">
      <span className="truncate" aria-hidden="true">
        {text}
      </span>
      <ChevronDown size={15} className="shrink-0 text-mute" aria-hidden="true" />
      <select className="absolute inset-0 h-full w-full cursor-pointer rounded-full text-base opacity-0 [&_option]:bg-surface [&_option]:text-ink [&_optgroup]:bg-surface [&_optgroup]:text-mute" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </span>
  )
}

function DateChip({ label, value, text, min, max, onChange }: { label: string; value: string; text: string; min?: string; max?: string; onChange: (v: string) => void }) {
  return (
    <span className="chip relative">
      <span aria-hidden="true">{text}</span>
      <input type="date" className="absolute inset-0 h-full w-full cursor-pointer rounded-full text-base opacity-0" aria-label={label} value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} onClick={(e) => openPicker(e.currentTarget)} />
    </span>
  )
}

export function DraftCard({ d, data, s, today, multi, effect, onEdit, onOpen }: { d: CapDraft; data: AppData; s: Settings; today: ISODate; multi: boolean; effect?: Effect; onEdit: (p: Partial<CapDraft>) => void; onOpen: () => void }) {
  const money = useMoney()
  const fid = useId()
  const { owed } = d
  const cat = d.categoryId ? data.categories.find((c) => c.id === d.categoryId) : undefined
  const accountOf = (id: string | undefined) => data.accounts.find((a) => a.id === id)
  const currencyOf = (id: string | undefined) => accountOf(id)?.currency ?? s.baseCurrency
  // A debt is counted in your main currency.
  const cur = owed ? s.baseCurrency : currencyOf(d.accountId)
  const foreign = cur !== s.baseCurrency
  const amount = useAmountText(d.amount, cur, (c) => onEdit({ amount: c && Math.abs(c), how: undefined, said: undefined, noRate: undefined, toAmount: undefined }))
  const accounts = data.accounts.filter((a) => !a.archived)
  const from = owed ? accounts.filter((a) => !isDebtType(a.type)) : accounts
  const payer = !owed && d.type === 'income' ? d.from : undefined
  // A client who owes nothing and pays something that is not their fee: income like any other.
  const extra = !!payer && !!effect && !!d.amount && !effect.before && !effect.fees.length
  const paying = !!payer && !extra
  const onCard = !owed && d.type === 'expense' && accountOf(d.accountId)?.type === 'credit'
  const unpaid = isUnpaid(data, d)
  const noRate = lacksRate(data, s, d)
  const name = owed ? owed.person || d.payee : d.payee

  if (d.saved)
    return (
      <li className="flex items-center gap-3 rounded-[20px] border border-divider p-3.5">
        <CircleCheck size={20} className="shrink-0 text-pos" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-semibold">{name || cat?.name || 'Movimiento'}</span>
        <span className="text-sm text-mute">Guardado</span>
      </li>
    )

  const problem = !d.amount
    ? d.noRate
      ? `Escribe el monto en ${currencyWord(cur)}: falta poner a cómo está el ${d.noRate}`
      : (d.missing ?? 'Falta el monto')
    : noRate
      ? `Falta poner en Ajustes a cómo está el ${noRate}`
      : owed
        ? !owed.person.trim()
          ? 'Escribe quién te debe'
          : ''
        : !d.accountId
          ? 'Elige una cuenta'
          : d.type === 'transfer' && !d.toAccountId
            ? 'Elige la cuenta de destino'
            : ''

  let note = ''
  if (extra) {
    note = `${d.from} está al día: esto entra como un ingreso más.`
  } else if (effect?.fees.length && d.amount && paying && !noRate) {
    const said = feesPaid(effect.fees)
    note =
      effect.over > 0
        ? `${said} y queda al día. Los otros ${money(effect.over)} entran como ingreso.`
        : effect.after > 0
          ? `${said}. A ${d.from} le quedan ${money(effect.after)} por pagar.`
          : effect.before > 0
            ? `${said} y queda al día.`
            : `${said}, por adelantado.`
  } else if (effect && d.amount && paying && !noRate) {
    note =
      effect.over > 0
        ? `${d.from} queda al día. Te debía ${money(effect.before)}: los otros ${money(effect.over)} entran como ingreso.`
        : effect.after > 0
          ? `A ${d.from} le quedan ${money(effect.after)} por pagar.`
          : `Con esto ${d.from} queda al día.`
  } else if (owed?.again && effect) {
    note = effect.before === d.amount ? 'Es lo que le queda por pagar: ya está en Me deben.' : `En Me deben le quedan ${money(effect.before)} por pagar. Márcalo solo si es una deuda nueva.`
  } else if (owed && effect && effect.before > 0) {
    note = `Ya te debe ${money(effect.before)}. Con esto serán ${money(effect.after)}.`
  } else if (owed) {
    note = owed.kind === 'sale' ? 'Va a Me deben. Contará como ingreso cuando te pague.' : 'Va a Me deben. No cuenta como gasto.'
  } else if (unpaid) {
    note = 'Si todavía no lo has pagado, anótalo el día que lo pagues.'
  } else if (d.owing === 'borrowed') {
    note = 'Es prestado: al guardarlo cuenta como ingreso. Para llevar aparte lo que debes, crea una cuenta de tipo Préstamo.'
  }

  const badges = [d.toAmount ? `Llegan ${money(d.toAmount, { currency: currencyOf(d.toAccountId) })}` : '', d.how ?? '', diffDays(d.date, today) > 0 ? 'Fecha futura' : '', d.note ?? '', ...d.tags.map((t) => `#${t}`)].filter(Boolean)
  const pick = (v: string) => {
    const p = turnInto(data, s, today, d, v as What)
    onEdit({ ...p, ...('from' in p ? { payer: p.from } : {}) })
  }
  const line = 'min-w-0 w-full truncate rounded-[8px] bg-transparent px-1 outline-none focus:bg-surface'
  // Left out: its data fades, not the reason why.
  const faded = multi && !d.include ? 'opacity-60' : ''
  return (
    <li className="rounded-[20px] bg-raised p-3.5 anim-rise">
      <div className={`flex items-center gap-3 ${faded}`}>
        {multi ? (
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#3d5cf5]" checked={d.include} onChange={(e) => onEdit({ include: e.target.checked })} aria-label={`Incluir ${name || 'movimiento'}`} />
        ) : null}
        {owed || paying ? <Tile icon="HandCoins" color="teal" size={36} /> : <Tile icon={d.type === 'transfer' ? 'Repeat' : (cat?.icon ?? 'CircleDashed')} color={cat?.color ?? 'gray'} size={36} />}
        <div className="min-w-0 flex-1">
          {owed ? (
            <>
              <input
                className={`${line} py-0.5 font-semibold`}
                value={owed.person}
                placeholder="¿Quién te debe?"
                aria-label="Quién te debe"
                autoComplete="off"
                autoCapitalize="words"
                list={`${fid}-people`}
                onChange={(e) => onEdit({ owed: { ...owed, person: e.target.value } })}
                maxLength={40}
              />
              <datalist id={`${fid}-people`}>
                {withClients(knownPeople(data.receivables), data.clients).map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </>
          ) : null}
          <input
            className={owed ? `${line} py-0.5 text-sm text-mute` : `${line} py-1 font-semibold`}
            value={d.payee}
            placeholder={owed ? (owed.kind === 'sale' ? '¿De qué? (opcional)' : '¿Para qué? (opcional)') : d.type === 'transfer' ? 'Transferencia' : 'Concepto'}
            aria-label="Concepto"
            autoComplete="off"
            onChange={(e) => onEdit({ payee: e.target.value })}
            maxLength={owed ? 60 : 80}
          />
        </div>
        <span className="flex items-center gap-1">
          <span className={`text-sm font-semibold ${d.type === 'income' && !owed ? 'text-pos' : 'text-mute'}`} aria-hidden="true">
            {owed || d.type === 'transfer' ? '' : d.type === 'income' ? '+' : '−'}
            {foreign ? cur : ''}
          </span>
          <input
            className="num rounded-[8px] bg-transparent px-1 py-1 text-right font-semibold outline-none focus:bg-surface"
            style={{ width: `calc(${Math.min(13, Math.max(3, amount.value.length))}ch + 10px)` }}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            aria-label={`Monto en ${cur}`}
            {...amount}
          />
        </span>
      </div>
      <div className={`mt-2.5 flex flex-wrap gap-1.5 sm:pl-[48px] ${faded}`}>
        <PickChip label="Qué es" value={whatIs(d)} text={WHAT[whatIs(d)]} onChange={pick}>
          {(Object.keys(WHAT) as What[]).map((w) => (
            <option key={w} value={w}>
              {WHAT[w]}
            </option>
          ))}
        </PickChip>
        {d.type !== 'transfer' && owed?.kind !== 'loan' && !paying ? (
          <PickChip label="Categoría" value={d.categoryId ?? ''} text={cat?.name ?? 'Sin categoría'} onChange={(v) => onEdit({ categoryId: v || undefined })}>
            <option value="">Sin categoría</option>
            <CategoryOptions categories={data.categories} kind={d.type === 'income' ? 'income' : 'expense'} value={d.categoryId} />
          </PickChip>
        ) : null}
        {owed?.kind !== 'sale' ? (
          <PickChip
            label={d.type === 'transfer' ? 'Desde' : 'Cuenta'}
            value={d.accountId ?? ''}
            text={accountOf(d.accountId)?.name ?? (owed ? NO_ACCOUNT : 'Cuenta…')}
            onChange={(v) => onEdit({ ...moveTo(data, s, d, { accountId: v || undefined }), ...(owed ? { owed: { ...owed, out: !!v } } : {}) })}
          >
            <option value="">{owed ? NO_ACCOUNT : 'Cuenta…'}</option>
            {from.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </PickChip>
        ) : null}
        {d.type === 'transfer' ? (
          <PickChip label="Hacia" value={d.toAccountId ?? ''} text={accountOf(d.toAccountId) ? `Hacia ${accountOf(d.toAccountId)?.name}` : 'Hacia…'} onChange={(v) => onEdit(moveTo(data, s, d, { toAccountId: v || undefined }))}>
            <option value="">Hacia…</option>
            {accounts
              .filter((a) => a.id !== d.accountId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </PickChip>
        ) : null}
        {onCard ? (
          <PickChip label="Cuotas" value={String(d.months ?? 1)} text={d.months ? `${d.months} cuotas` : 'Un solo pago'} onChange={(v) => onEdit({ months: Number(v) > 1 ? Number(v) : undefined })}>
            <option value={1}>Un solo pago</option>
            {[...new Set([...PARTS, ...(d.months ? [d.months] : [])])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n} cuotas
                </option>
              ))}
          </PickChip>
        ) : null}
        <DateChip label="Fecha" value={d.date} text={fmtRelDay(d.date, s.locale, today)} max={owed ? today : undefined} onChange={(v) => v && onEdit({ date: v })} />
        {owed ? <DateChip label="Cuándo paga" value={owed.due ?? ''} text={owed.due ? `Paga ${fmtOn(owed.due, s.locale, today)}` : '¿Cuándo paga?'} min={d.date} onChange={(v) => onEdit({ owed: { ...owed, due: v || undefined } })} /> : null}
        {d.payer && d.type === 'income' && !owed && !extra ? (
          <button type="button" className="chip" aria-pressed={paying} onClick={() => onEdit({ from: paying ? undefined : d.payer })}>
            {paying ? <Check size={15} aria-hidden="true" /> : null} {data.receivables.some((r) => samePerson(r.person, d.payer ?? '') && isOwed(r, today)) ? 'Descontar de lo que te debe' : 'Es su mensualidad'}
          </button>
        ) : null}
        {unpaid ? (
          <button type="button" className="chip" onClick={() => onEdit({ owing: undefined })}>
            Ya lo pagué
          </button>
        ) : null}
        {/* What a payment is for comes from its debt: there is nothing else to fill in. */}
        {!paying ? (
          <button type="button" className={`chip ${faded ? '' : 'text-link'}`} onClick={onOpen}>
            Más opciones
          </button>
        ) : null}
      </div>
      {problem || d.dup || badges.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5 sm:pl-[48px]">
          {[problem, d.dup ? 'Posible duplicado' : ''].filter(Boolean).map((t) => (
            <span key={t} className="badge badge-warn">
              <TriangleAlert size={12} aria-hidden="true" /> {t}
            </span>
          ))}
          {badges.map((t) => (
            <span key={t} className="badge">
              {t}
            </span>
          ))}
        </div>
      ) : null}
      {note ? <p className="mt-2 text-[13px] text-mute sm:pl-[48px]">{note}</p> : null}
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
