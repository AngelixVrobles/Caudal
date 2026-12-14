import { useId, useState } from 'react'
import { CircleCheck, Plus, TriangleAlert } from 'lucide-react'
import { useData } from '../data/store'
import { openSheet, useDerived } from '../app/state'
import { BigMoney, Money, useMoney } from '../ui/Money'
import { Empty, PageHead, SectionHead, Stat, Tile } from '../ui/bits'
import { AmountInput, Field } from '../ui/Field'
import { ChartCard, LineArea } from '../charts/charts'
import { isDebtType } from '../data/defaults'
import { addMonths, fmtMonth } from '../lib/dates'
import { fmtNumber } from '../lib/money'
import { averages, niceRound, toBase } from '../engine/finance'
import { payoff, type DebtIn } from '../engine/plan'

type Strat = 'avalanche' | 'snowball'

export function Deudas() {
  const data = useData()
  const { ctx, bal, today } = useDerived()
  const money = useMoney()
  const fid = useId()
  const loc = ctx.s.locale
  const debts = data.accounts.filter((a) => !a.archived && isDebtType(a.type))
  const items: (DebtIn & { assumedMin: boolean; noApr: boolean; color: string; icon: string })[] = debts
    .map((a) => {
      const balance = Math.max(0, -toBase(ctx, bal.get(a.id) ?? 0, a.currency))
      const min = a.minPayment ? toBase(ctx, a.minPayment, a.currency) : Math.max(Math.round(balance * 0.03), niceRound(balance * 0.01))
      return { id: a.id, name: a.name, balance, apr: a.apr ?? 0, min, assumedMin: !a.minPayment, noApr: !a.apr, color: a.color, icon: a.icon }
    })
    .filter((d) => d.balance > 0)
  const total = items.reduce((s, d) => s + d.balance, 0)
  const minTotal = items.reduce((s, d) => s + d.min, 0)
  const monthlyInterest = items.reduce((s, d) => s + Math.round((d.balance * d.apr) / 1200), 0)
  const avg = averages(ctx, 3)
  const spare = Math.max(0, avg.income - avg.expense)
  const [extra, setExtra] = useState<number | null>(spare > 0 ? niceRound(spare * 0.5) : null)
  const [strat, setStrat] = useState<Strat>('avalanche')
  const ext = extra ?? 0
  const av = items.length ? payoff(items, ext, 'avalanche') : null
  const sn = items.length ? payoff(items, ext, 'snowball') : null
  const base = items.length ? payoff(items, 0, 'avalanche') : null
  const chosen = strat === 'avalanche' ? av : sn
  const saved = base && chosen && base.feasible && chosen.feasible ? base.interest - chosen.interest : 0
  const monthsSaved = base && chosen && base.feasible && chosen.feasible ? base.months - chosen.months : 0
  const missing = items.filter((d) => d.noApr || d.assumedMin)

  if (!debts.length) {
    return (
      <div>
        <PageHead title="Deudas" sub="Un plan claro para salir de deudas." />
        <div className="card">
          <Empty icon="TrendingDown" title="Sin deudas registradas" body="Si tienes tarjetas de crédito o préstamos, agrégalos y te decimos en qué orden pagarlos para ahorrar más intereses.">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'account' })}>
              <Plus size={16} aria-hidden="true" /> Agregar tarjeta o préstamo
            </button>
          </Empty>
        </div>
      </div>
    )
  }

  return (
    <div>
      <PageHead
        title="Deudas"
        sub={
          <>
            Debes <Money cents={total} className="font-semibold text-ink" /> en {items.length} {items.length === 1 ? 'cuenta' : 'cuentas'}
          </>
        }
        actions={
          <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'account' })}>
            <Plus size={16} aria-hidden="true" /> Agregar
          </button>
        }
      />
      {items.length ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Stat label="Deuda total">
              <Money cents={total} decimals="never" />
            </Stat>
            <Stat label="Pagos mínimos" sub="Al mes, sumados">
              <Money cents={minTotal} decimals="never" />
            </Stat>
            <Stat label="Intereses al mes" sub="Aproximado con tu saldo de hoy">
              <Money cents={monthlyInterest} decimals="never" className={monthlyInterest > 0 ? 'text-neg' : ''} />
            </Stat>
            <Stat label="Sin deudas en" sub={chosen?.feasible ? fmtMonth(addMonths(today, chosen.months), loc, true) : 'Sube tu pago mensual'}>
              {chosen?.feasible ? `${chosen.months} ${chosen.months === 1 ? 'mes' : 'meses'}` : '—'}
            </Stat>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.2fr]">
            <section className="card" aria-labelledby="plan-t">
              <SectionHead id="plan-t" title="Tu plan" />
              <Field label="Pago extra al mes" htmlFor={`${fid}-x`} hint={spare > 0 ? `En promedio te sobran ${money(spare, { decimals: 'never' })} al mes.` : 'Aunque sea poco, el pago extra acorta mucho el plazo.'}>
                <AmountInput id={`${fid}-x`} value={extra} onChange={setExtra} />
              </Field>
              {debts.length === 1 && chosen?.feasible ? (
                <p className="mt-4 text-sm">
                  Liquidas en <span className="font-semibold">{chosen.months} {chosen.months === 1 ? 'mes' : 'meses'}</span> y pagas <Money cents={chosen.interest} className="font-semibold" decimals="never" /> en intereses.
                </p>
              ) : null}
              <div className={`mt-4 grid grid-cols-2 gap-2 ${debts.length === 1 ? 'hidden' : ''}`}>
                {(
                  [
                    ['avalanche', 'Avalancha', 'Primero la tasa más alta', av],
                    ['snowball', 'Bola de nieve', 'Primero la más pequeña', sn],
                  ] as const
                ).map(([k, name, hint, r]) => (
                  <button key={k} type="button" aria-pressed={strat === k} onClick={() => setStrat(k)} className={`rounded-[20px] p-4 text-left transition-colors ${strat === k ? 'bg-raised ring-2 ring-[var(--c-ink)]' : 'bg-raised/50 hover:bg-raised'}`}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{name}</span>
                      {k === 'avalanche' && av && sn && av.interest <= sn.interest ? <span className="badge badge-pos">Menos intereses</span> : null}
                      {k === 'snowball' && sn && av && sn.order[0] && av.order[0] && sn.order[0].month < av.order[0].month ? <span className="badge badge-brand">Victoria rápida</span> : null}
                    </span>
                    <span className="mt-0.5 block text-[13px] text-mute">{hint}</span>
                    {r && r.feasible ? (
                      <span className="mt-3 block text-sm">
                        <span className="block">
                          <span className="font-semibold">{r.months}</span> meses
                        </span>
                        <span className="block text-mute">
                          <Money cents={r.interest} decimals="never" /> en intereses
                        </span>
                      </span>
                    ) : (
                      <span className="mt-3 flex items-center gap-1.5 text-sm text-warn">
                        <TriangleAlert size={14} aria-hidden="true" /> No alcanza
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {chosen?.feasible && saved > 0 ? (
                <p className="mt-4 flex items-start gap-2 text-sm">
                  <CircleCheck size={17} className="mt-0.5 shrink-0 text-pos" aria-hidden="true" />
                  <span>
                    Con <Money cents={ext} className="font-semibold" decimals="never" /> extra ahorras <Money cents={saved} className="font-semibold" decimals="never" /> de intereses y terminas {monthsSaved} {monthsSaved === 1 ? 'mes' : 'meses'} antes que pagando solo mínimos.
                  </span>
                </p>
              ) : null}
              {chosen && !chosen.feasible ? (
                <p className="mt-4 flex items-start gap-2 text-sm text-warn">
                  <TriangleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" /> Con estos pagos la deuda no baja: los intereses crecen más rápido. Sube el pago extra.
                </p>
              ) : null}
              {chosen?.feasible ? (
                <ol className="mt-5 flex flex-col gap-2">
                  {chosen.order.map((o, i) => {
                    const d = items.find((x) => x.id === o.id)
                    return (
                      <li key={o.id} className="flex items-center gap-3 rounded-[12px] bg-raised p-3">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface text-[13px] font-semibold">{i + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 wrap-break-word font-medium">{o.name}</span>
                          <span className="block text-[13px] text-mute">
                            Liquidada en {fmtMonth(addMonths(today, o.month), loc, true).toLowerCase()}
                            {d?.apr ? ` · ${fmtNumber(d.apr, loc, 1)}% anual` : ''}
                          </span>
                        </span>
                        {d ? <Money cents={d.balance} className="text-sm font-semibold" decimals="never" /> : null}
                      </li>
                    )
                  })}
                </ol>
              ) : null}
            </section>

            <div className="flex flex-col gap-4">
              {chosen?.feasible && chosen.totals.length > 2 ? (
                <ChartCard
                  title="Cómo baja tu deuda"
                  sub={`Saldo total mes a mes con el método ${strat === 'avalanche' ? 'avalancha' : 'bola de nieve'}`}
                  table={{ head: ['Mes', 'Saldo'], rows: chosen.totals.map((v, i) => [fmtMonth(addMonths(today, i), loc, true), money(v)]) }}
                >
                  <LineArea points={chosen.totals.map((v, i) => ({ date: addMonths(today, i), value: v }))} markToday={false} zeroLine={false} height={220} ariaLabel={`La deuda llega a cero en ${chosen.months} meses`} labelFor={(d) => fmtMonth(d, loc, true)} />
                </ChartCard>
              ) : null}
              <section className="card" aria-labelledby="dl-t">
                <SectionHead id="dl-t" title="Tus deudas" />
                <ul>
                  {items.map((d) => {
                    const acc = debts.find((a) => a.id === d.id)
                    return (
                      <li key={d.id}>
                        <button type="button" className="row-btn" onClick={() => acc && openSheet({ kind: 'account', account: acc })}>
                          <Tile icon={d.icon} color={d.color} />
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 wrap-break-word font-medium">{d.name}</span>
                            <span className="block text-[13px] text-mute">
                              {d.noApr ? 'Tasa sin capturar' : `${fmtNumber(d.apr, loc, 1)}% anual`} · mínimo <Money cents={d.min} />
                              {d.assumedMin ? ' (estimado)' : ''}
                            </span>
                          </span>
                          <BigMoney cents={d.balance} className="text-[18px]" decimals={false} />
                        </button>
                      </li>
                    )
                  })}
                </ul>
                {missing.length ? (
                  <p className="mt-3 flex items-start gap-2 text-[13px] text-warn">
                    <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    Agrega la tasa y el pago mínimo de {missing.map((m) => m.name).join(', ')} para un plan exacto.
                  </p>
                ) : null}
              </section>
            </div>
          </div>
        </div>
      ) : (
        <div className="card">
          <Empty icon="Trophy" title="¡Sin saldo pendiente!" body="Tus tarjetas y préstamos están en cero. Sigue así: paga el total cada mes para no generar intereses." />
        </div>
      )}
      <p className="mt-6 max-w-[70ch] text-[13px] text-faint">
        Cálculo aproximado: intereses mensuales sobre el saldo y sin nuevos cargos. Comisiones e impuestos sobre intereses varían por banco; revisa tu estado de cuenta.
      </p>
    </div>
  )
}
