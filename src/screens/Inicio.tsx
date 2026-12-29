import { useState } from 'react'
import { ArrowLeftRight, Calculator, Camera, ChevronDown, CircleAlert, CircleCheck, Mic, Plus, TriangleAlert } from 'lucide-react'
import type { Recurring, Tx } from '../data/types'
import type { Coming } from '../engine/agenda'
import { store, useData, useSettings } from '../data/store'
import { go, goTo, openSheet, showTxs, useDerived } from '../app/state'
import { BigMoney, Money, useMoney } from '../ui/Money'
import { Avatar, Empty, LinkButton, Meter, SectionHead, Tile } from '../ui/bits'
import { PlasticChip } from '../ui/Plastic'
import { TxRow } from '../ui/TxRow'
import { toast } from '../ui/toast'
import { LineArea, Ring, Sparkline } from '../charts/charts'
import { CardBadge } from '../features/CardBits'
import { countWord, FeeBadge, FeeMoney, PaidButton } from '../features/ClientBits'
import { InsightList } from '../features/InsightList'
import { useAI } from '../features/ai'
import { useDictationAvailable } from '../features/voice'
import { fmtDay, fmtOn, fmtPeriodName, fmtRelDay } from '../lib/dates'
import { lowerFirst, merchantKey } from '../lib/text'
import { cardGroups } from '../engine/cards'
import { feeMonth, feeName, feeWords } from '../engine/clients'
import { between, bizOf, elapsedShare, netWorthSeries, recurringCurrency, summarize } from '../engine/finance'
import { alreadyNoted, confirmOccurrence, nextAfter } from '../engine/recurring'
import { defaultAccount } from '../engine/parse'

const STATUS = {
  ok: { label: 'Vas bien', cls: 'badge-pos', Icon: CircleCheck },
  tight: { label: 'Con cuidado', cls: 'badge-warn', Icon: TriangleAlert },
  over: { label: 'Te pasaste', cls: 'badge-neg', Icon: CircleAlert },
  short: { label: 'Falta efectivo', cls: 'badge-neg', Icon: CircleAlert },
} as const

function greeting(name?: string) {
  const h = new Date().getHours()
  const g = h < 6 ? 'Buenas noches' : h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
  return name ? `${g}, ${name}` : g
}

function QuickActions() {
  const ai = useAI()
  const voice = useDictationAvailable()
  const acts = [
    { label: 'Agregar', Icon: Plus, run: () => openSheet({ kind: 'capture' }), primary: true },
    ...(ai.offer ? [{ label: 'Factura', Icon: Camera, run: () => openSheet({ kind: 'capture', mode: 'photo' }), primary: false }] : []),
    ...(voice ? [{ label: 'Dictar', Icon: Mic, run: () => openSheet({ kind: 'capture', mode: 'voice' }), primary: false }] : []),
    { label: 'Transferir', Icon: ArrowLeftRight, run: () => openSheet({ kind: 'tx', draft: { type: 'transfer' } }), primary: false },
    { label: '¿Me alcanza?', Icon: Calculator, run: () => openSheet({ kind: 'simulate' }), primary: false },
  ]
  return (
    <div className="mt-6 flex gap-1 sm:gap-3">
      {acts.map((a) => (
        <button key={a.label} type="button" onClick={a.run} className="group flex min-w-0 flex-1 flex-col items-center gap-2 sm:flex-none sm:px-1">
          <span className={`grid h-12 w-12 place-items-center rounded-full transition-transform group-active:scale-95 ${a.primary ? 'bg-pill text-on-pill' : 'bg-raised text-ink group-hover:bg-[color-mix(in_oklab,var(--c-raised)_80%,var(--c-ink))]'}`}>
            <a.Icon size={21} aria-hidden="true" />
          </span>
          <span className="max-w-full text-balance text-center text-[12.5px] font-medium leading-tight hyphens-auto">{a.label}</span>
        </button>
      ))}
    </div>
  )
}

function Hero() {
  const { sts, ctx } = useDerived()
  const s = useSettings()
  const money = useMoney()
  const [why, setWhy] = useState(false)
  const st = STATUS[sts.status]
  const share = elapsedShare(ctx.period, ctx.today)
  const p = sts.plan
  // Over for the whole period, or only for today, with money left for the days to come.
  const over = sts.leftPeriod < 0
  const days = `${sts.daysLeft} ${sts.daysLeft === 1 ? 'día' : 'días'}`
  if (sts.basis === 'none') {
    return (
      <section className="card" aria-labelledby="hero-t">
        <h2 id="hero-t" className="eyebrow">
          Disponible hoy
        </h2>
        <p className="mt-3 max-w-[40ch] text-[17px]">Agrega una cuenta y tu ingreso para saber cuánto puedes gastar cada día.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'account' })}>
            Agregar cuenta
          </button>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'recurring', draft: { type: 'income', name: 'Sueldo', freq: 'semimonthly' } })}>
            Agregar ingreso
          </button>
        </div>
        <QuickActions />
      </section>
    )
  }
  return (
    <section className="card" aria-labelledby="hero-t">
      <div className="flex items-start justify-between gap-3">
        <h2 id="hero-t" className="eyebrow mt-1">
          Disponible hoy
        </h2>
        <span className={`badge ${st.cls}`}>
          <st.Icon size={13} aria-hidden="true" /> {sts.status === 'over' && !over ? 'Te pasaste hoy' : st.label}
        </span>
      </div>
      <div className="@container mt-2">
        <BigMoney fit cents={sts.today} className={`[--max:56px] sm:[--max:68px] ${sts.today < 0 ? 'text-neg' : ''}`} decimals={false} />
      </div>
      <p className="mt-1 text-[15px] text-mute">
        {sts.status === 'short' && sts.cashLeft !== null ? (
          <>
            Te faltan <Money cents={-sts.cashLeft} className="font-semibold text-neg" /> para cubrir tus pagos
            {p.nextIncome ? ` antes de tu ingreso del ${fmtDay(p.nextIncome, s.locale)}` : ' de este periodo'}.
          </>
        ) : !over ? (
          <>
            Te quedan <Money cents={sts.leftPeriod} className="font-semibold text-ink" /> para {days} · <Money cents={sts.perDay} decimals="never" /> al día
          </>
        ) : (
          <>
            Te pasaste por <Money cents={-sts.leftPeriod} className="font-semibold text-neg" /> en este periodo
          </>
        )}
      </p>
      {sts.limitedByCash && sts.status !== 'short' && p.nextIncome ? (
        <p className="mt-1 text-[13px] text-warn">Tu efectivo manda hasta tu ingreso del {fmtDay(p.nextIncome, s.locale)}.</p>
      ) : null}
      {sts.basis === 'plan' && sts.flexBudget > 0 ? (
        <div className="mt-5">
          <Meter value={sts.flexSpent} max={sts.flexBudget} tone={sts.flexSpent > sts.flexBudget ? 'neg' : 'brand'} marker={share} label="Gasto flexible del periodo" height={10} />
          <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-[13px] text-mute">
            <span className="whitespace-nowrap">
              Gastado <Money cents={sts.flexSpent} className="text-ink" /> de <Money cents={sts.flexBudget} />
            </span>
            <span className="whitespace-nowrap">
              Hoy: <Money cents={sts.spentToday} className="text-ink" />
            </span>
          </div>
        </div>
      ) : null}
      <button type="button" className="mt-4 inline-flex min-h-[36px] items-center gap-1 text-sm font-semibold text-link" aria-expanded={why} onClick={() => setWhy(!why)}>
        ¿Cómo se calcula?
        <ChevronDown size={16} className={`transition-transform ${why ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {why ? (
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-[12px] bg-raised p-4 text-sm">
          {sts.basis === 'plan' ? (
            <>
              <dt className="text-mute">Ingreso del periodo</dt>
              <dd className="num money-sensitive text-right">{money(p.plannedIncome)}</dd>
              {p.bizCosts ? (
                <>
                  <dt className="text-mute">Gastos de tus negocios</dt>
                  <dd className="num money-sensitive text-right">−{money(p.bizCosts)}</dd>
                </>
              ) : null}
              <dt className="text-mute">Pagos fijos</dt>
              <dd className="num money-sensitive text-right">−{money(p.billsPaid + p.billsUpcoming)}</dd>
              <dt className="text-mute">Ahorro para metas</dt>
              <dd className="num money-sensitive text-right">−{money(Math.max(p.savingsPlan, p.savingsDone))}</dd>
              <dt className="font-semibold">Para gastar en el periodo</dt>
              <dd className="num money-sensitive text-right font-semibold">{money(sts.flexBudget)}</dd>
              {over ? (
                <>
                  <dt className="text-mute">Ya gastaste</dt>
                  <dd className="num money-sensitive text-right">−{money(sts.flexSpent)}</dd>
                  <dt className="font-semibold">Te pasaste por</dt>
                  <dd className="num money-sensitive text-right font-semibold text-neg">{money(-sts.leftPeriod)}</dd>
                </>
              ) : (
                <>
                  <dt className="text-mute">Ya gastaste (antes de hoy)</dt>
                  <dd className="num money-sensitive text-right">−{money(sts.flexSpent - sts.spentToday)}</dd>
                  <dt className="text-mute">Entre {days}</dt>
                  <dd className="num money-sensitive text-right">{money(Math.round((sts.flexBudget - sts.flexSpent + sts.spentToday) / Math.max(1, sts.daysLeft)), { decimals: 'never' })} / día</dd>
                </>
              )}
            </>
          ) : null}
          {sts.cashLeft !== null && (sts.basis === 'cash' || sts.limitedByCash) ? (
            <>
              <dt className={`text-mute ${sts.basis === 'plan' ? 'mt-2 border-t border-divider pt-2' : ''}`}>Dinero en cuentas de uso diario</dt>
              <dd className={`num money-sensitive text-right ${sts.basis === 'plan' ? 'mt-2 border-t border-divider pt-2' : ''}`}>{money(sts.liquid)}</dd>
              <dt className="text-mute">{p.nextIncome ? `Pagos antes del ${fmtDay(p.nextIncome, s.locale)}` : 'Pagos que faltan del periodo'}</dt>
              <dd className="num money-sensitive text-right">−{money(p.billsBeforeIncome)}</dd>
              {sts.cardsDue ? (
                <>
                  <dt className="text-mute">Pago de tarjetas</dt>
                  <dd className="num money-sensitive text-right">−{money(sts.cardsDue)}</dd>
                </>
              ) : null}
            </>
          ) : null}
          {s.buffer ? (
            <>
              <dt className="text-mute">Colchón que nunca cuenta</dt>
              <dd className="num money-sensitive text-right">{money(s.buffer)}</dd>
            </>
          ) : null}
          {sts.cashLeft !== null && (sts.basis === 'cash' || sts.limitedByCash) ? (
            <>
              <dt className="font-semibold">Queda en efectivo</dt>
              <dd className={`num money-sensitive text-right font-semibold ${sts.cashLeft < 0 ? 'text-neg' : ''}`}>{money(sts.cashLeft)}</dd>
              <dd className="col-span-2 mt-1 text-[13px] text-mute">
                {sts.status === 'short' ? 'Tus cuentas de uso diario no alcanzan para los pagos que vienen. Mueve dinero de tu ahorro o pospón un pago.' : 'Usamos lo que sea menor: tu plan del periodo o el efectivo que tienes hasta tu próximo ingreso.'}
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      <QuickActions />
    </section>
  )
}

function DueRow({ r }: { r: Recurring }) {
  const data = useData()
  const { ctx, today } = useDerived()
  const cat = ctx.cat.get(r.categoryId ?? '')
  const currency = recurringCurrency(ctx, r)
  const confirm = () => {
    const acc = ctx.acc.get(r.accountId ?? '') ?? ctx.acc.get(defaultAccount(data, today, r.type) ?? '')
    if (!acc) {
      openSheet({ kind: 'account' })
      return
    }
    const { tx, next } = confirmOccurrence(r, r.nextDate, r.amount, acc.id)
    // Without an account of its own, its amount is in the main currency.
    tx.amount = between(ctx, r.amount, currency, acc.currency)
    store.bulk({ txs: [tx], lists: [{ kind: 'recurring', item: next }] })
    toast(`${r.name} registrado`, { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: [tx], lists: [{ kind: 'recurring', item: r }] }) } })
  }
  const noted = alreadyNoted(data, r)
  const join = (t: Tx) => {
    // The movement stays as it is, now as this payment. A subscription that charged something else has changed its price.
    const same = (ctx.acc.get(t.accountId)?.currency ?? currency) === currency
    const { next } = confirmOccurrence(r, r.nextDate, r.subscription && same ? t.amount : r.amount)
    store.bulk({ txs: [{ ...t, recurringId: r.id }], lists: [{ kind: 'recurring', item: next }] })
    toast(`${r.name}: listo, ya estaba anotado`, { action: { label: 'Deshacer', run: () => store.bulk({ txs: [t], lists: [{ kind: 'recurring', item: r }] }) } })
  }
  const skip = () => {
    const next = { ...r, nextDate: nextAfter(r.nextDate, r.freq) }
    store.upsert('recurring', next)
    toast(`${r.name}: se omitió esta vez`, { action: { label: 'Deshacer', run: () => store.upsert('recurring', r) } })
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
      <Tile icon={r.type === 'income' ? 'Banknote' : (cat?.icon ?? 'Repeat')} color={r.type === 'income' ? 'teal' : (cat?.color ?? 'gray')} />
      <div className="min-w-[150px] flex-1">
        <div className="line-clamp-2 wrap-break-word font-medium">{r.name}</div>
        <div className="text-[13px] text-mute">
          {r.nextDate < today ? 'Venció ' : ''}
          {fmtRelDay(r.nextDate, ctx.s.locale, today).toLowerCase()} · <Money cents={r.type === 'income' ? r.amount : -r.amount} currency={currency} sign={r.type === 'income'} className={r.type === 'income' ? 'text-pos' : ''} />
        </div>
      </div>
      <div className="flex gap-1 max-sm:-ml-3 max-sm:w-[calc(100%+12px)]">
        <button type="button" className="btn btn-ghost btn-sm" aria-label={`Omitir ${r.name}`} onClick={skip}>
          Omitir
        </button>
        <button type="button" className="btn btn-ghost btn-sm" aria-label={`${r.name}: otro monto`} onClick={() => openSheet({ kind: 'confirm', rec: r })}>
          Otro monto
        </button>
        <button type="button" className="btn btn-soft btn-sm max-sm:ml-auto" aria-label={`${r.name}: ${r.type === 'income' ? 'llegó' : 'pagado'}`} onClick={confirm}>
          {r.type === 'income' ? 'Llegó' : 'Pagado'}
        </button>
      </div>
      {noted ? (
        <div className="flex w-full items-center gap-3 rounded-[14px] bg-raised py-2 pr-2 pl-3.5 text-sm">
          <p className="flex-1">
            Ya anotaste <Money cents={noted.amount} currency={ctx.acc.get(noted.accountId)?.currency} className="font-semibold" /> {fmtOn(noted.date, ctx.s.locale, today)}
            {merchantKey(noted.payee) === merchantKey(r.name) ? '' : ` (${noted.payee})`}. ¿Es este?
          </p>
          <button type="button" className="btn btn-soft btn-sm shrink-0 bg-surface" aria-label={`${r.name}: sí, es ese`} onClick={() => join(noted)}>
            Sí, es ese
          </button>
        </div>
      ) : null}
    </li>
  )
}

export function DueCard() {
  const { due } = useDerived()
  if (!due.length) return null
  return (
    <section className="card" aria-labelledby="due-t">
      <SectionHead id="due-t" title="Por confirmar" action={due.length > 4 ? <LinkButton onClick={() => go('recurrentes')}>Ver todos</LinkButton> : undefined} />
      <p className="-mt-1.5 mb-1 text-sm text-mute">Confirma lo que ya se cobró o se depositó para que tus saldos cuadren.</p>
      <ul className="divide-y divide-divider">
        {due.slice(0, 4).map((r) => (
          <DueRow key={r.id} r={r} />
        ))}
      </ul>
    </section>
  )
}

function ForecastCard() {
  const { fc, ctx } = useDerived()
  const money = useMoney()
  const loc = ctx.s.locale
  if (fc.points.length < 2) return null
  return (
    <section className="card" aria-labelledby="fc-t">
      <SectionHead id="fc-t" title="Próximos 30 días" action={<LinkButton onClick={() => go('reportes')}>Detalle</LinkButton>} />
      <div className="-mt-1 mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-mute">
        <span>
          Hoy <Money cents={fc.start} className="font-semibold text-ink" decimals="never" />
        </span>
        <span>
          En 30 días <Money cents={fc.end} className={`font-semibold ${fc.end < 0 ? 'text-neg' : 'text-ink'}`} decimals="never" />
        </span>
        {fc.firstBelow ? (
          <span className="badge badge-neg">
            <CircleAlert size={12} aria-hidden="true" /> Negativo desde el {fmtDay(fc.firstBelow, loc)}
          </span>
        ) : null}
      </div>
      <LineArea points={fc.points} markMin ariaLabel={`Saldo proyectado de cuentas de uso diario. Mínimo de ${money(fc.min.value, { decimals: 'never' })} el ${fmtDay(fc.min.date, loc)}.`} height={190} />
    </section>
  )
}

function BudgetCard() {
  const { lines, ctx, cur } = useDerived()
  const share = elapsedShare(ctx.period, ctx.today)
  const withBudget = lines.filter((l) => l.available > 0).sort((a, b) => b.pct - a.pct)
  // Personal spending only: a business's costs are on its own screen.
  const own = [...cur.byCat.entries()].filter(([id]) => !bizOf(ctx, id))
  return (
    <section className="card" aria-labelledby="bud-t">
      <SectionHead id="bud-t" title={`Presupuesto · ${fmtPeriodName(ctx.period, ctx.s.locale, ctx.s.startDay)}`} action={<LinkButton onClick={() => go('presupuesto')}>Ver todo</LinkButton>} />
      {withBudget.length ? (
        <ul className="flex flex-col gap-4">
          {withBudget.slice(0, 5).map((l) => (
            <li key={l.cat.id}>
              <button type="button" className="w-full text-left" onClick={() => showTxs({ categoryId: l.cat.id, from: ctx.period.start, to: ctx.period.end })}>
                <div className="mb-1.5 flex items-center gap-2.5">
                  <Tile icon={l.cat.icon} color={l.cat.color} size={28} />
                  <span className="flex-1 truncate font-medium">{l.cat.name}</span>
                  <span className="text-right text-sm">
                    {l.left >= 0 ? (
                      <>
                        <Money cents={l.left} className="font-semibold" /> <span className="text-mute">libres</span>
                      </>
                    ) : (
                      <span className="font-semibold text-neg">
                        <Money cents={-l.left} /> de más
                      </span>
                    )}
                  </span>
                </div>
                <Meter value={l.spent} max={l.available} tone={l.pace === 'over' ? 'neg' : l.pace === 'ahead' ? 'warn' : 'brand'} marker={share} label={`${l.cat.name}: ${Math.round(l.pct * 100)}% usado`} />
              </button>
            </li>
          ))}
        </ul>
      ) : own.length ? (
        <ul className="flex flex-col gap-3">
          {own
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([id, v]) => {
              const c = ctx.cat.get(id)
              return (
                <li key={id} className="flex items-center gap-2.5">
                  <Tile icon={c?.icon ?? 'CircleDashed'} color={c?.color} size={28} />
                  <span className="flex-1 truncate font-medium">{c?.name ?? 'Sin categoría'}</span>
                  <Money cents={v} className="font-semibold" />
                </li>
              )
            })}
        </ul>
      ) : (
        <p className="text-sm text-mute">{cur.bizExpense ? 'Aquí verás tus gastos personales. Los de tus negocios están en Negocios.' : 'Cuando registres gastos verás aquí en qué se va tu dinero.'}</p>
      )}
    </section>
  )
}

function WorthCard() {
  const { worth, health, ctx } = useDerived()
  const [open, setOpen] = useState(false)
  const series = netWorthSeries(ctx, 6)
  const prev = series.length > 1 ? series[series.length - 2].value : null
  const delta = prev !== null ? worth.net - prev : null
  // The tip goes with the part that loses the most points.
  const weakest = [...health.parts].sort((a, b) => (1 - b.score) * b.weight - (1 - a.score) * a.weight).find((x) => x.score < 1)
  const ringColor = health.tone === 'good' ? 'var(--c-pos)' : health.tone === 'warn' ? 'var(--c-warn)' : health.tone === 'bad' ? 'var(--c-neg)' : 'var(--c-s1)'
  return (
    <section className="card @container" aria-labelledby="nw-t">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="nw-t" className="eyebrow">
            Patrimonio neto
          </h2>
          <BigMoney cents={worth.net} className="mt-1.5 block text-[34px]" decimals={false} />
          {delta !== null ? (
            <p className="mt-1 text-[13px] text-mute">
              <Money cents={delta} sign tone={delta >= 0 ? 'pos' : 'neg'} className="font-semibold" /> desde el periodo anterior
            </p>
          ) : null}
        </div>
        {series.length > 2 ? (
          <div className="hidden shrink-0 @min-[340px]:block">
            <Sparkline values={series.map((p) => p.value)} width={110} height={44} />
          </div>
        ) : null}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" className="rounded-[12px] bg-raised p-3 text-left hover:bg-[color-mix(in_oklab,var(--c-raised)_85%,var(--c-ink))]" onClick={() => go('cuentas')}>
          <div className="text-[12px] font-medium text-mute">Tienes</div>
          <Money cents={worth.assets} className="font-semibold" decimals="never" />
        </button>
        <button type="button" className="rounded-[12px] bg-raised p-3 text-left hover:bg-[color-mix(in_oklab,var(--c-raised)_85%,var(--c-ink))]" onClick={() => go('deudas')}>
          <div className="text-[12px] font-medium text-mute">Debes</div>
          <Money cents={worth.debts} className="font-semibold" decimals="never" />
        </button>
      </div>
      <div className="mt-5 border-t border-divider pt-5">
        <button type="button" className="flex w-full items-center gap-4 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Ring pct={health.score / 100} size={64} stroke={7} color={ringColor}>
            <span className="display text-[20px]">{health.enoughData ? health.score : '–'}</span>
          </Ring>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Salud financiera: {health.enoughData ? health.label : 'faltan datos'}</span>
            <span className="block text-[13px] text-mute">{weakest ? weakest.tip : 'Todo en orden. Sigue así.'}</span>
          </span>
          <ChevronDown size={18} className={`shrink-0 text-mute transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {open ? (
          <ul className="mt-4 flex flex-col gap-3">
            {health.parts.map((p) => (
              <li key={p.key}>
                <div className="mb-1 flex justify-between gap-3 text-sm">
                  <span className="font-medium">{p.label}</span>
                  <span className="text-mute">
                    {Math.round(p.score * p.weight)} / {p.weight}
                  </span>
                </div>
                <Meter value={p.score} max={1} tone={p.score >= 0.8 ? 'pos' : p.score >= 0.5 ? 'brand' : 'warn'} label={p.label} height={6} />
                <p className="mt-1 text-[13px] text-mute">{p.detail}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}

/** Who paid this month and who has not: the ones who owe you can be marked as paid from here. */
function FeesCard() {
  const data = useData()
  const { ctx, today } = useDerived()
  const m = feeMonth(data, ctx.s, today, today)
  const owing = m.rows.filter((r) => r.owed.length)
  if (!m.count && !owing.length && !data.clients.some((c) => c.active)) return null
  const next = m.rows.flatMap((r) => (r.fee && r.state === 'soon' ? [r.fee] : r.next ? [r.next] : [])).sort((a, b) => (a.date < b.date ? -1 : 1))[0]
  return (
    <section className="card" aria-labelledby="fees-t">
      <SectionHead id="fees-t" title="Mensualidades" action={<LinkButton onClick={() => go('mensualidades')}>Ver todo</LinkButton>} />
      {m.count ? (
        <>
          <div className="-mt-1 mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm text-mute">
            <span className="font-semibold text-ink">{m.paid === m.count ? (m.count === 1 ? 'Ya te pagó este mes' : `Los ${m.count} pagaron este mes`) : `${m.paid} de ${m.count} pagaron este mes`}</span>
            <span>
              <Money cents={m.collected} decimals="never" /> de <Money cents={m.expected} decimals="never" />
            </span>
          </div>
          <Meter value={m.collected} max={m.expected} tone="pos" label={`Cobrado ${m.expected ? Math.round((m.collected / m.expected) * 100) : 0} por ciento de las mensualidades del mes`} />
        </>
      ) : null}
      {owing.length ? (
        <ul className="@container mt-2 divide-y divide-divider">
          {owing.slice(0, 3).map(({ c, owed, left }) => {
            const amount = owed.length > 1 ? <Money cents={left} className="font-semibold" /> : <FeeMoney r={owed[0]} left className="font-semibold" />
            return (
              <li key={c.id} className="flex items-center gap-2 py-1">
                <button type="button" className="row-btn min-w-0 flex-1" onClick={() => openSheet({ kind: 'clientView', clientId: c.id })}>
                  <Avatar name={c.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{c.name}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <FeeBadge r={owed[0]} text={owed.length > 1 ? `Debe ${countWord(c.freq, owed.length)}` : owed[0].date.slice(0, 7) !== today.slice(0, 7) ? `Debe ${feeWords(owed)}` : undefined} />
                      <span className="text-sm @[400px]:hidden">{amount}</span>
                    </span>
                  </span>
                  <span className="hidden @[400px]:block">{amount}</span>
                </button>
                <PaidButton c={c} r={owed[0]} more={owed.length > 1} />
              </li>
            )
          })}
        </ul>
      ) : next ? (
        <p className="mt-3 text-sm text-mute">
          Nadie te debe. El próximo cobro es {fmtOn(next.date, ctx.s.locale, today)}: {next.person}.
        </p>
      ) : null}
      {owing.length > 3 ? (
        <button type="button" className="link mt-2 text-sm" onClick={() => go('mensualidades')}>
          Ver a los {owing.length} que te deben
        </button>
      ) : null}
    </section>
  )
}

/** The cards and what each one asks for. The detail is in Tarjetas. */
function CardsCard() {
  const { cards, ctx, today } = useDerived()
  const groups = cardGroups(ctx, cards)
  if (!groups.length) return null
  return (
    <section className="card" aria-labelledby="cards-t">
      <SectionHead id="cards-t" title="Tarjetas" action={<LinkButton onClick={() => go('tarjetas')}>Ver todo</LinkButton>} />
      <ul className="divide-y divide-divider">
        {groups.slice(0, 4).map((g) => {
          const c = g.first
          return (
            <li key={g.id}>
              <button type="button" className="row-btn" onClick={() => goTo('tarjetas', `tarjeta-${g.id}`)}>
                <PlasticChip color={g.main.account.color} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 wrap-break-word font-medium">{g.main.account.name}</span>
                  <span className="mt-1 block">
                    <CardBadge c={c} />
                  </span>
                </span>
                <span className="text-right">
                  {(c.left > 0 ? g.sides.filter((s) => s.left > 0) : g.sides.slice(0, 1)).map((s) => (
                    <Money key={s.account.id} cents={c.left > 0 ? s.left : s.debt} currency={s.currency} className="block font-semibold" />
                  ))}
                  <span className="block text-[13px] text-mute">{c.left > 0 && c.due ? (c.due >= today ? `hasta el ${fmtDay(c.due, ctx.s.locale)}` : 'por pagar') : 'debes hoy'}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function ComingIcon({ u }: { u: Coming }) {
  const { ctx } = useDerived()
  if (u.card)
    return (
      <span className="grid w-9 shrink-0 place-items-center">
        <PlasticChip color={u.card.color} size={36} />
      </span>
    )
  if (u.fees) return <Tile icon="CalendarCheck" color="teal" size={36} />
  const cat = ctx.cat.get(u.r?.categoryId ?? '')
  return <Tile icon={u.income ? 'Banknote' : (cat?.icon ?? 'Repeat')} color={u.income ? 'teal' : (cat?.color ?? 'gray')} size={36} />
}

function UpcomingCard() {
  const { soon, ctx, today } = useDerived()
  const items = soon.slice(0, 6)
  const total = soon.reduce((s, u) => (u.income ? s : s + u.base), 0)
  const open = (u: Coming) => {
    if (u.card) openSheet({ kind: 'cardPay', account: u.card })
    else if (u.fees?.length === 1 && u.fees[0].clientId) openSheet({ kind: 'clientView', clientId: u.fees[0].clientId })
    else if (u.fees) go('mensualidades')
    else if (u.r) openSheet({ kind: 'recurring', rec: u.r })
  }
  return (
    <section className="card" aria-labelledby="up-t">
      <SectionHead id="up-t" title="Próximos 14 días" action={<LinkButton onClick={() => go('recurrentes')}>Recurrentes</LinkButton>} />
      {items.length ? (
        <>
          <p className="-mt-1.5 mb-2 text-sm text-mute">
            <Money cents={total} className="font-semibold text-ink" /> en pagos que vienen
          </p>
          <ul className="divide-y divide-divider">
            {items.map((u) => (
              <li key={u.id}>
                <button type="button" className="row-btn" onClick={() => open(u)}>
                  <ComingIcon u={u} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 wrap-break-word font-medium">{u.name}</span>
                    <span className="block text-[13px] text-mute">
                      {fmtRelDay(u.date, ctx.s.locale, today)}
                      {u.card ? ' · pago de tarjeta' : ''}
                      {u.fees?.length === 1 ? ` · ${lowerFirst(feeName(u.fees[0]))}` : ''}
                      {u.fees && u.fees.length > 1 ? ` · ${u.fees.slice(0, 2).map((r) => r.person).join(', ')}${u.fees.length > 2 ? ` y ${u.fees.length - 2} más` : ''}` : ''}
                    </span>
                  </span>
                  <Money cents={u.income ? u.amount : -u.amount} currency={u.currency} sign={u.income} className={`font-semibold ${u.income ? 'text-pos' : ''}`} />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="text-sm text-mute">
          <p>Sin pagos programados. Agrega alquiler, servicios y suscripciones para que nada te sorprenda.</p>
          <button type="button" className="btn btn-soft btn-sm mt-3" onClick={() => openSheet({ kind: 'recurring' })}>
            <Plus size={16} aria-hidden="true" /> Agregar pago fijo
          </button>
        </div>
      )}
    </section>
  )
}

function RecentCard() {
  const data = useData()
  const { ctx } = useDerived()
  const recent = data.txs.slice(0, 7)
  return (
    <section className="card" aria-labelledby="rec-t">
      <SectionHead id="rec-t" title="Movimientos recientes" action={<LinkButton onClick={() => go('movimientos')}>Ver todos</LinkButton>} />
      {recent.length ? (
        <ul>
          {recent.map((t) => (
            <TxRow key={t.id} t={t} ctx={ctx} showDate onOpen={(tx) => openSheet({ kind: 'tx', tx })} />
          ))}
        </ul>
      ) : (
        <Empty icon="Receipt" title="Aún no hay movimientos" body="Escribe «350 colmado ayer» y listo. También puedes importar un CSV de tu banco.">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'capture' })}>
            <Plus size={16} aria-hidden="true" /> Agregar
          </button>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'csv' })}>
            Importar CSV
          </button>
        </Empty>
      )}
    </section>
  )
}

export function Inicio() {
  const s = useSettings()
  const { insights, ctx } = useDerived()
  const month = summarize(ctx, ctx.period.start, ctx.period.end)
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-2 sm:mb-7">
        <div>
          <p className="text-[15px] text-mute">{greeting(s.name)}</p>
          <h1 className="display mt-1 text-[30px] sm:text-[40px]">Tu dinero hoy</h1>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span className="text-mute max-sm:w-full">{fmtPeriodName(ctx.period, s.locale, s.startDay)}</span>
          <span>
            <span className="text-mute">Ingresos </span>
            <Money cents={month.income} className="font-semibold text-pos" decimals="never" />
          </span>
          <span>
            <span className="text-mute">Gastos </span>
            <Money cents={month.expense} className="font-semibold" decimals="never" />
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:gap-5">
        <div className="flex min-w-0 flex-col gap-4 xl:flex-[7] xl:gap-5">
          <Hero />
          <DueCard />
          {insights.length ? (
            <section aria-labelledby="ins-t">
              <h2 id="ins-t" className="sr-only">
                Alertas e ideas
              </h2>
              <InsightList items={insights} max={3} />
            </section>
          ) : null}
          <FeesCard />
          <CardsCard />
          <ForecastCard />
          <BudgetCard />
        </div>
        <div className="flex min-w-0 flex-col gap-4 xl:flex-[5] xl:gap-5">
          <WorthCard />
          <UpcomingCard />
          <RecentCard />
        </div>
      </div>
    </div>
  )
}
