import { ChevronDown, Pencil, Plus, ReceiptText } from 'lucide-react'
import type { Account, Tx } from '../data/types'
import { openSheet, showTxs, useDerived } from '../app/state'
import { BigMoney, Money, useMoney } from '../ui/Money'
import { Empty, Meter, PageHead, Stat } from '../ui/bits'
import { Plastic, PlasticChip } from '../ui/Plastic'
import { TxRow } from '../ui/TxRow'
import { Columns } from '../charts/charts'
import { CardBadge } from '../features/CardBits'
import { capitalize, diffDays, fmtDay, fmtLongDay, fmtMonth, fmtOn } from '../lib/dates'
import { currencyWord, fmtNumber, fmtPct } from '../lib/money'
import { cardGroups, cardTotals, freeDays, instalments, pastStatements, payIn, TYPICAL_APR, usageTone, type CardGroup, type CardState } from '../engine/cards'

const edit = (account: Account) => openSheet({ kind: 'account', account })
const add = () => openSheet({ kind: 'account', draft: { type: 'credit' } })

// --- what to pay ---------------------------------------------------------------------------------------------

/** One balance of the card: what it takes not to pay interest, and the least it accepts. */
function Ask({ c, dual }: { c: CardState; dual: boolean }) {
  const where = dual ? ` en ${currencyWord(c.currency)}` : ''
  if (c.left <= 0)
    return (
      <div>
        <div className="eyebrow">{dual ? capitalize(where.trim()) : 'Último corte'}</div>
        <p className="mt-1.5 text-[22px] font-semibold leading-tight">{c.statement > 0 ? 'Pagado' : 'Sin deuda'}</p>
        <p className="mt-1 text-sm text-mute">
          {c.statement > 0 ? (
            <>
              Cubriste los <Money cents={c.statement} currency={c.currency} /> del corte.
            </>
          ) : c.favor ? (
            <>
              Tienes <Money cents={c.favor} currency={c.currency} /> a favor.
            </>
          ) : (
            'Ese corte cerró en cero.'
          )}
        </p>
      </div>
    )
  const title = c.status === 'late' ? 'Sin pago anotado' : c.status === 'financed' ? 'Quedó del corte' : c.cut ? 'Para no pagar intereses' : 'Debes'
  return (
    <div className="@container">
      <div className="eyebrow">
        {title}
        {where}
      </div>
      <BigMoney cents={c.left} currency={c.currency} className="mt-1.5 block text-[length:clamp(26px,13cqi,40px)]" />
      <p className="mt-1.5 text-sm text-mute">
        {c.minLeft > 0 ? (
          <>
            Mínimo <Money cents={c.minLeft} currency={c.currency} className="font-semibold text-ink" />
            {c.minFrom === 'estimate' ? ' (estimado)' : ''}
          </>
        ) : (
          'El mínimo ya está cubierto.'
        )}
      </p>
    </div>
  )
}

/** The month of the card on a line: it closed, today, the last day to pay, it closes again. */
function Cycle({ c }: { c: CardState }) {
  const { ctx, today } = useDerived()
  const loc = ctx.s.locale
  if (!c.cut || !c.nextCut) return null
  const span = diffDays(c.nextCut, c.cut)
  const at = (d: string) => Math.max(0, Math.min(100, (diffDays(d, c.cut!) / span) * 100))
  const now = at(today)
  const owing = !!c.due && c.left > 0 && c.due >= today
  const tone = c.status === 'soon' || c.status === 'today' ? 'var(--c-warn)' : 'var(--c-s1)'
  const marks = [
    { label: 'Cortó', day: c.cut, side: 'text-left' },
    ...(c.due ? [{ label: c.due < today ? 'Se pagaba hasta' : 'Pagas hasta', day: c.due, side: 'text-center' }] : []),
    { label: c.nextCut === today ? 'Corta hoy' : 'Vuelve a cortar', day: c.nextCut, side: 'text-right' },
  ]
  return (
    <div>
      <div className="relative mx-1.5 h-9" aria-hidden="true">
        <div className="absolute inset-x-0 top-6 h-1.5 rounded-full" style={{ background: 'var(--c-track)' }} />
        <div className="absolute left-0 top-6 h-1.5 rounded-full" style={{ width: `${now}%`, background: 'var(--c-axis)' }} />
        {owing ? <div className="absolute top-6 h-1.5" style={{ left: `${now}%`, width: `${Math.max(0, at(c.due!) - now)}%`, background: tone }} /> : null}
        {c.due ? <span className="absolute top-[27px] h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] bg-surface" style={{ left: `${at(c.due)}%`, borderColor: owing ? tone : 'var(--c-axis)' }} /> : null}
        <span className="absolute top-[27px] h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink" style={{ left: `${now}%` }} />
        <span className="absolute top-0 text-[12px] font-semibold leading-none" style={{ left: `${now}%`, transform: `translateX(-${now}%)` }}>
          Hoy
        </span>
      </div>
      <dl className="mt-1.5 flex justify-between gap-2 text-[13px] leading-snug">
        {marks.map((m) => (
          <div key={m.label} className={m.side}>
            <dt className="text-mute">{m.label}</dt>
            <dd className="font-semibold">{fmtDay(m.day, loc)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Usage({ g }: { g: CardGroup }) {
  const { ctx } = useDerived()
  if (g.limit === null || g.free === null)
    return (
      <button type="button" className="link mt-3 inline-flex min-h-[36px] items-center text-sm" onClick={() => edit(g.main.account)}>
        Poner el límite de crédito
      </button>
    )
  const r = g.used / g.limit
  const tone = usageTone(r)
  return (
    <div className="mt-4">
      <Meter value={g.used} max={g.limit} tone={tone === 'pos' ? 'brand' : tone} label={`Uso del límite de ${g.main.account.name}`} height={6} />
      <p className="mt-2 flex justify-between gap-3 text-[13px] text-mute">
        <span>Usas {fmtPct(r, ctx.s.locale)}</span>
        <span>
          {g.free >= 0 ? (
            <>
              Te quedan <Money cents={g.free} currency={g.main.currency} decimals="never" className="font-semibold text-ink" />
            </>
          ) : (
            <>
              Pasaste el límite por <Money cents={-g.free} currency={g.main.currency} decimals="never" className="font-semibold text-neg" />
            </>
          )}
        </span>
      </p>
    </div>
  )
}

// --- the rest of a card -----------------------------------------------------------------------------------------

function Moves({ g }: { g: CardGroup }) {
  const { ctx } = useDerived()
  const since = g.main.cut
  const all = g.sides.flatMap((c) => c.moves.map((m) => m.tx)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt))
  const fresh = since ? all.filter((t) => t.date > since) : []
  const list = (fresh.length ? fresh : all).slice(0, 6)
  const open = (t: Tx) => openSheet({ kind: 'tx', tx: t })
  return (
    <section>
      <h3 className="text-[17px]">{fresh.length ? 'Desde el corte' : 'Últimos movimientos'}</h3>
      {list.length ? (
        <>
          <ul className="mt-1">
            {list.map((t) => (
              <TxRow key={t.id} t={t} ctx={ctx} onOpen={open} showDate />
            ))}
          </ul>
          <div className="mt-1 flex flex-wrap gap-x-4">
            {g.sides.map((c) => (
              <button key={c.account.id} type="button" className="link inline-flex min-h-[36px] items-center text-sm" onClick={() => showTxs({ accountId: c.account.id })}>
                Ver todos{g.sides.length > 1 ? ` en ${currencyWord(c.currency)}` : ''}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-2 text-sm text-mute">Cuando anotes una compra con esta tarjeta, sale aquí.</p>
      )}
    </section>
  )
}

function Parts({ c }: { c: CardState }) {
  const list = instalments(c)
  if (!list.length) return null
  return (
    <section>
      <h3 className="text-[17px]">En cuotas</h3>
      <ul className="mt-1 divide-y divide-divider">
        {list.map((p) => (
          <li key={p.tx.id} className="py-3">
            <button type="button" className="flex w-full items-start justify-between gap-3 text-left hover:underline" onClick={() => openSheet({ kind: 'tx', tx: p.tx })}>
              <span className="font-medium [overflow-wrap:anywhere]">{p.tx.payee || 'Compra en cuotas'}</span>
              <span className="shrink-0 text-right">
                <Money cents={p.part} currency={c.currency} className="font-semibold" />
                <span className="text-[13px] text-mute"> al mes</span>
              </span>
            </button>
            <div className="mt-2">
              <Meter value={p.done} max={p.months} height={6} label={`Cuotas pasadas al estado de cuenta: ${p.done} de ${p.months}`} />
            </div>
            <p className="mt-1.5 flex justify-between gap-3 text-[13px] text-mute">
              <span>
                {p.done} de {p.months} cuotas
              </span>
              <span>
                Faltan <Money cents={p.left} currency={c.currency} />
              </span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Past({ c }: { c: CardState }) {
  const { ctx } = useDerived()
  const all = pastStatements(c)
  const list = all.slice(Math.max(0, all.findIndex((p) => p.balance > 0)))
  if (list.length < 2) return null
  const loc = ctx.s.locale
  return (
    <section>
      <h3 className="text-[17px]">Tus últimos cortes</h3>
      <p className="mb-3 mt-0.5 text-sm text-mute">Lo que pedía cada estado de cuenta.</p>
      <Columns
        height={170}
        currency={c.currency}
        ariaLabel={`Balance de los últimos ${list.length} cortes`}
        series={[{ label: 'Balance al corte', color: 'var(--c-s1)' }]}
        groups={list.map((p) => ({ label: fmtMonth(p.cut, loc, true).slice(0, 3), title: `Corte del ${fmtDay(p.cut, loc)}`, values: [p.balance] }))}
      />
    </section>
  )
}

const PLANS = [3, 6, 12]

/** Why pay all of it at once: the same debt in 3, 6 and 12 months. */
function Cost({ c }: { c: CardState }) {
  const { ctx } = useDerived()
  if (c.left < 100_00) return null
  const apr = c.apr ?? TYPICAL_APR
  return (
    <section>
      <h3 className="text-[17px]">Lo que cuesta no pagarlo todo</h3>
      <table className="mt-1 w-full text-left text-sm">
        <thead>
          <tr className="text-mute">
            <th className="py-2 pr-2 font-semibold">Si lo pagas</th>
            <th className="px-2 py-2 text-right font-semibold">Al mes</th>
            <th className="py-2 pl-2 text-right font-semibold">Intereses</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t border-divider">
            <td className="py-2.5 pr-2">{c.status === 'late' || c.status === 'financed' ? 'Ya mismo' : 'Todo a tiempo'}</td>
            <td className="px-2 py-2.5 text-right">
              <Money cents={c.left} currency={c.currency} decimals="never" />
            </td>
            <td className="py-2.5 pl-2 text-right font-semibold text-pos">{c.status === 'late' || c.status === 'financed' ? 'Los menos' : 'Ninguno'}</td>
          </tr>
          {PLANS.map((n) => {
            const p = payIn(c.left, apr, n)
            return (
              <tr key={n} className="border-t border-divider">
                <td className="py-2.5 pr-2">En {n} meses</td>
                <td className="px-2 py-2.5 text-right">
                  <Money cents={p.monthly} currency={c.currency} decimals="never" />
                </td>
                <td className="py-2.5 pl-2 text-right">
                  <Money cents={p.interest} currency={c.currency} decimals="never" className="font-semibold text-neg" />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="hint mt-2">
        Estimado sin compras nuevas y con {c.apr ? 'tu tasa' : 'una tasa común aquí'} de {fmtNumber(apr, ctx.s.locale, 2)}% al año. Con solo el mínimo tomaría años.{' '}
        {c.apr ? null : (
          <button type="button" className="link" onClick={() => edit(c.account)}>
            Poner mi tasa
          </button>
        )}
      </p>
    </section>
  )
}

// --- a card ------------------------------------------------------------------------------------------------------

function CardPanel({ g, loud }: { g: CardGroup; loud: boolean }) {
  const { ctx, today } = useDerived()
  const loc = ctx.s.locale
  const c = g.first
  const a = g.main.account
  const dual = g.sides.length > 1
  const debt = g.sides.some((s) => s.debt > 0)
  const free = freeDays(g.main, today)
  const noDates = !c.cutDay || !c.dueDay
  return (
    <li id={`tarjeta-${g.id}`} className="card scroll-mt-4">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-8">
        <div>
          <Plastic
            name={<h2 className="line-clamp-2 text-[19px] leading-snug [overflow-wrap:anywhere]">{a.name}</h2>}
            last4={a.last4}
            color={a.color}
            currencies={g.sides.map((s) => s.currency)}
            action={
              <button type="button" className="icon-btn -mr-2.5 -mt-2.5 shrink-0 text-white hover:bg-white/15" aria-label={`Editar ${a.name}`} onClick={() => edit(a)}>
                <Pencil size={18} aria-hidden="true" />
              </button>
            }
          >
            <div className="text-[13px] text-white/85">Debes hoy</div>
            <div className="flex flex-wrap gap-x-4 text-[22px] font-semibold leading-tight">
              {g.sides.map((s) => (
                <Money key={s.account.id} cents={s.debt} currency={s.currency} />
              ))}
            </div>
          </Plastic>
          <Usage g={g} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <CardBadge c={c} />
            {c.due && c.left > 0 && c.due >= today ? <span className="text-sm text-mute">Último día: {fmtLongDay(c.due, loc).toLowerCase()}</span> : null}
          </div>
          <div className={`grid gap-5 ${dual ? 'sm:grid-cols-2' : ''}`}>
            {g.sides.map((s) => (
              <Ask key={s.account.id} c={s} dual={dual} />
            ))}
          </div>
          {debt || g.main.cut ? (
            <div className="flex gap-2">
              {debt ? (
                <button type="button" className={`btn ${loud ? 'btn-primary' : 'btn-soft'} flex-1 px-4 sm:min-w-[150px] sm:flex-none`} onClick={() => openSheet({ kind: 'cardPay', account: c.account })} aria-label={`Anotar pago de ${a.name}`}>
                  Anotar pago
                </button>
              ) : null}
              {g.main.cut ? (
                <button type="button" className="btn btn-ghost px-4" onClick={() => openSheet({ kind: 'statement', account: a })} aria-label={`Estado de cuenta de ${a.name}`}>
                  <ReceiptText size={17} aria-hidden="true" className="max-[420px]:hidden" /> Estado de cuenta
                </button>
              ) : null}
            </div>
          ) : null}
          {noDates ? (
            <div className="rounded-[16px] bg-raised p-4">
              <p className="text-[15px]">{c.dueDay ? 'Dinos qué día corta, y separamos lo que ya toca pagar de lo que compraste después.' : 'Dinos qué día corta y hasta cuándo se paga, y te avisamos antes de que venza.'}</p>
              <button type="button" className="btn btn-soft btn-sm mt-3 bg-surface" onClick={() => edit(a)}>
                Poner {c.dueDay ? 'el día de corte' : 'las fechas'}
              </button>
            </div>
          ) : null}
          <Cycle c={g.main} />
          {g.main.cut ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-mute">Para el próximo corte</dt>
                <dd className="mt-0.5 text-[17px] font-semibold">
                  {g.sides.map((s, i) => (
                    <span key={s.account.id}>
                      {i ? ' + ' : ''}
                      <Money cents={s.fresh} currency={s.currency} />
                    </span>
                  ))}
                </dd>
                {g.main.nextDue ? <dd className="text-[13px] text-mute">Se paga hasta el {fmtDay(g.main.nextDue, loc)}</dd> : null}
              </div>
              {free !== null && c.status !== 'late' ? (
                <div>
                  <dt className="text-mute">Si compras hoy</dt>
                  <dd className="mt-0.5 text-[17px] font-semibold">{free} días</dd>
                  <dd className="text-[13px] text-mute">para pagarlo sin intereses</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>
      </div>
      <details className="group mt-5 border-t border-divider pt-1.5">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 rounded-md font-semibold [&::-webkit-details-marker]:hidden">
          Movimientos y detalles
          <ChevronDown size={19} className="text-mute transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid grid-cols-1 gap-7 pb-2 pt-3 lg:grid-cols-2 lg:gap-x-10">
          <Moves g={g} />
          <div className="flex flex-col gap-7">
            {g.sides.map((s) => (
              <Parts key={s.account.id} c={s} />
            ))}
            <Cost c={c} />
            <Past c={g.main} />
          </div>
        </div>
      </details>
    </li>
  )
}

/** Which card gives the most days to pay for something bought today. */
function BestToday({ groups }: { groups: CardGroup[] }) {
  const { ctx, today } = useDerived()
  const list = groups
    .flatMap((g) => {
      const days = freeDays(g.main, today)
      return days === null || g.first.status === 'late' || (g.free !== null && g.free <= 0) ? [] : [{ g, days, costs: g.first.status === 'financed' }]
    })
    .sort((a, b) => Number(a.costs) - Number(b.costs) || b.days - a.days)
  if (list.length < 2) return null
  return (
    <section className="card" aria-labelledby="mejor-hoy">
      <h2 id="mejor-hoy" className="text-[19px] leading-tight">
        ¿Con cuál compro hoy?
      </h2>
      <p className="mt-1 text-sm text-mute">Los días que tendrías para pagar sin intereses, si pagas todo el corte.</p>
      <ul className="mt-3 divide-y divide-divider">
        {list.map(({ g, days, costs }, i) => (
          <li key={g.id} className="flex items-center gap-3 py-3">
            <PlasticChip color={g.main.account.color} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                <span className="[overflow-wrap:anywhere]">{g.main.account.name}</span>
                {i === 0 && !costs ? <span className="badge badge-pos">La mejor hoy</span> : null}
              </div>
              <div className="text-[13px] text-mute">
                {costs ? (
                  'Ya tiene balance generando intereses'
                ) : (
                  <>
                    Se pagaría {fmtOn(g.main.nextDue!, ctx.s.locale, today)}
                    {g.free !== null ? (
                      <>
                        {' · '}te quedan <Money cents={g.free} currency={g.main.currency} decimals="never" />
                      </>
                    ) : null}
                  </>
                )}
              </div>
            </div>
            <div className="num shrink-0 text-right font-semibold">{days} días</div>
          </li>
        ))}
      </ul>
    </section>
  )
}

const RULES = [
  ['El corte', 'Es el día en que el banco suma lo que compraste en el mes y te manda el estado de cuenta.'],
  ['El último día para pagar', 'Llega de 20 a 25 días después. Si para entonces pagas todo lo del corte, no hay intereses.'],
  ['El mínimo', 'Evita la mora, pero no los intereses: se cobran sobre lo que dejes sin pagar, día por día.'],
  ['Lo que compras después del corte', 'Entra en el siguiente. Por eso, comprar al otro día del corte te da más tiempo para pagar.'],
]

function HowItWorks() {
  return (
    <dl className="grid grid-cols-1 gap-x-10 gap-y-4 sm:grid-cols-2">
      {RULES.map(([t, d]) => (
        <div key={t}>
          <dt className="font-semibold">{t}</dt>
          <dd className="mt-0.5 max-w-[46ch] text-sm text-mute">{d}</dd>
        </div>
      ))}
    </dl>
  )
}

// --- the screen -----------------------------------------------------------------------------------------------------

export function Tarjetas() {
  const { ctx, cards, today } = useDerived()
  const money = useMoney()
  const loc = ctx.s.locale
  const groups = cardGroups(ctx, cards)
  const t = cardTotals(ctx, cards)
  const toPay = groups.find((g) => g.first.left > 0 && g.first.status !== 'setup')
  const addButton = (tone: string) => (
    <button type="button" className={`btn ${tone} btn-sm`} onClick={add}>
      <Plus size={16} aria-hidden="true" /> Agregar tarjeta
    </button>
  )

  if (!groups.length)
    return (
      <div>
        <PageHead title="Tarjetas" sub="Cuánto pagar, hasta cuándo y cómo no dar intereses." />
        <div className="card">
          <Empty icon="CreditCard" title="Agrega tu primera tarjeta de crédito" body="Con el día de corte y el último día para pagar, Caudal te dice cuánto pagar para no generar intereses y te avisa antes de que venza.">
            {addButton('btn-primary')}
          </Empty>
          <div className="border-t border-divider pt-6">
            <HowItWorks />
          </div>
        </div>
      </div>
    )

  return (
    <div>
      <PageHead title="Tarjetas" sub={groups.length === 1 ? '1 tarjeta' : `${groups.length} tarjetas`} actions={addButton(toPay ? 'btn-soft' : 'btn-primary')} />
      {/* With one card, the card itself says it all. */}
      {groups.length > 1 ? (
        <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Stat label="Por pagar del corte" sub={t.left ? (t.due ? (t.due < today ? 'Hay una vencida' : `La primera vence ${fmtOn(t.due, loc, today)}`) : 'Genera intereses') : 'Nada pendiente'}>
            <Money cents={t.left} decimals="never" />
          </Stat>
          <Stat label="Debes en total" sub={t.debt > t.left ? 'Con lo de después del corte' : undefined}>
            <Money cents={t.debt} decimals="never" />
          </Stat>
          <Stat label="Te queda de límite" sub={t.free === null ? 'Pon el límite de tus tarjetas' : t.free < 0 ? 'Pasaste el límite' : 'Entre todas tus tarjetas'}>
            {t.free === null ? '—' : <Money cents={t.free} decimals="never" className={t.free < 0 ? 'text-neg' : ''} />}
          </Stat>
          <Stat label="Uso del límite" sub={t.usage === null ? 'Falta el límite' : { pos: 'Bien: menos de 30%', warn: 'Lo ideal es menos de 30%', neg: 'Alto: lo ideal es menos de 30%' }[usageTone(t.usage)]}>
            {t.usage === null ? '—' : <span className={{ pos: '', warn: 'text-warn', neg: 'text-neg' }[usageTone(t.usage)]}>{fmtPct(t.usage, loc)}</span>}
          </Stat>
        </div>
      ) : null}
      <ul className="flex flex-col gap-4" aria-label={`Tus tarjetas. Debes ${money(t.debt)} en total`}>
        {groups.map((g) => (
          <CardPanel key={g.id} g={g} loud={g === toPay} />
        ))}
      </ul>
      <div className="mt-4 flex flex-col gap-4">
        <BestToday groups={groups} />
        <details className="card group">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 rounded-md font-semibold [&::-webkit-details-marker]:hidden">
            Cómo no pagar intereses
            <ChevronDown size={19} className="text-mute transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="pt-3">
            <HowItWorks />
          </div>
        </details>
      </div>
    </div>
  )
}
