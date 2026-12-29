import { useState } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { showTxs, useDerived } from '../app/state'
import { Money, useMoney } from '../ui/Money'
import { PageHead, Stat, Tile } from '../ui/bits'
import { Segmented } from '../ui/Field'
import { ChartCard, Columns, Heatmap, Legend, LineArea, Sankey, type SankeyLink, type SankeyNode } from '../charts/charts'
import { addDays, fmtDay, fmtMonth, fmtRelDay, shiftPeriod } from '../lib/dates'
import { fmtPct } from '../lib/money'
import { bizOf, cashflow, dailySpend, summarize, type Ctx } from '../engine/finance'
import { GROUP_LABEL } from '../data/defaults'
import type { Category } from '../data/types'

type Span = '3' | '6' | '12'

export function Reportes() {
  const { ctx, fc, today } = useDerived()
  const money = useMoney()
  const loc = ctx.s.locale
  const [span, setSpan] = useState<Span>('6')
  const n = Number(span)
  const flow = cashflow(ctx, n)
  const start = flow[0].period.start
  const end = today
  const sum = summarize(ctx, start, end)
  const prevStart = shiftPeriod(flow[0].period, -n, ctx.s.startDay).start
  const prev = summarize(ctx, prevStart, addDays(start, -1))
  // Only compare with a previous range the history fully covers.
  const firstTx = ctx.data.txs.length ? ctx.data.txs[ctx.data.txs.length - 1].date : null
  const comparable = !!firstTx && firstTx <= prevStart
  const complete = flow.length > 1 ? flow.slice(0, -1) : flow
  const avgIncome = Math.round(complete.reduce((s, f) => s + f.income, 0) / complete.length)
  const avgExpense = Math.round(complete.reduce((s, f) => s + f.expense, 0) / complete.length)
  // A business's sales are not what you earn: its costs come off first.
  const earned = avgIncome - Math.round(complete.reduce((s, f) => s + f.bizExpense, 0) / complete.length)
  const rate = earned > 0 ? (avgIncome - avgExpense) / earned : 0
  const best = [...complete].sort((a, b) => b.income - b.expense - (a.income - a.expense))[0]

  // Categories and income sources, ranked.
  const cats = ranked(ctx, sum.byCat, prev.byCat)
  const sourcesRanked = ranked(ctx, sum.incomeByCat, prev.incomeByCat)
  const merchants = [...sum.byPayee.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)

  // Sankey: income sources → needs / wants / savings / businesses / left over → top categories.
  const nodes: SankeyNode[] = []
  const links: SankeyLink[] = []
  const groupColor = { needs: 'var(--c-s1)', wants: 'var(--c-s2)', savings: 'var(--c-s3)', biz: 'var(--c-s4)', left: 'var(--c-axis)' } as const
  type Out = 'needs' | 'wants' | 'savings' | 'biz'
  const outOf = (id: string, c?: Category): Out => (bizOf(ctx, id) ? 'biz' : c?.group && c.group !== 'income' ? c.group : 'wants')
  const outLabel = (g: Out) => (g === 'biz' ? 'Negocios' : GROUP_LABEL[g])
  const incomes = [...sum.incomeByCat.entries()].sort((a, b) => b[1] - a[1])
  const topIn = incomes.slice(0, 3)
  const restIn = incomes.slice(3).reduce((s, [, v]) => s + v, 0)
  const leftOver = Math.max(0, sum.income - sum.expense)
  const deficit = Math.max(0, sum.expense - sum.income)
  const groups = [...(['needs', 'wants', 'savings'] as const).map((g) => ({ g: g as Out, v: sum.byGroup[g] })), { g: 'biz' as Out, v: sum.bizExpense }].filter((x) => x.v > 0)
  const outs = [...groups.map((x) => ({ id: x.g, v: x.v, color: groupColor[x.g], label: outLabel(x.g) })), ...(leftOver > 0 ? [{ id: 'left', v: leftOver, color: groupColor.left, label: 'Sobrante' }] : [])]
  const totalOut = outs.reduce((s, o) => s + o.v, 0)
  const sources = [...topIn.map(([id, v]) => ({ id: `in-${id}`, v, label: ctx.cat.get(id)?.name ?? 'Ingresos' })), ...(restIn > 0 ? [{ id: 'in-rest', v: restIn, label: 'Otros ingresos' }] : []), ...(deficit > 0 ? [{ id: 'in-deficit', v: deficit, label: 'De tus ahorros' }] : [])]
  for (const src of sources) nodes.push({ id: src.id, label: src.label, value: src.v, color: 'var(--c-mute)', col: 0 })
  for (const o of outs) nodes.push({ id: o.id, label: o.label, value: o.v, color: o.color, col: 1 })
  const totalIn = sources.reduce((s, x) => s + x.v, 0)
  if (totalIn > 0 && totalOut > 0) for (const src of sources) for (const o of outs) links.push({ from: src.id, to: o.id, value: Math.round((src.v * o.v) / totalIn), color: o.color })
  const topCats = cats.slice(0, 7)
  for (const x of topCats) {
    const g = outOf(x.id, x.c)
    nodes.push({ id: `c-${x.id}`, label: x.c?.name ?? 'Sin categoría', value: x.v, color: groupColor[g], col: 2 })
    links.push({ from: g, to: `c-${x.id}`, value: x.v, color: groupColor[g] })
  }
  const restByGroup: Record<Out, number> = { needs: 0, wants: 0, savings: 0, biz: 0 }
  for (const x of cats.slice(7)) restByGroup[outOf(x.id, x.c)] += x.v
  for (const g of ['needs', 'wants', 'savings', 'biz'] as const)
    if (restByGroup[g] > 0) {
      nodes.push({ id: `rest-${g}`, label: `Otros (${outLabel(g).toLowerCase()})`, value: restByGroup[g], color: groupColor[g], col: 2 })
      links.push({ from: g, to: `rest-${g}`, value: restByGroup[g], color: groupColor[g] })
    }
  const sankeyOk = sum.income > 0 && sum.expense > 0

  // Daily spending, last 12 weeks.
  const hmStart = addDays(today, -83)
  const daily = dailySpend(ctx, hmStart, today)

  return (
    <div>
      <PageHead
        title="Reportes"
        sub={`${fmtMonth(start, loc, true)} – ${fmtDay(end, loc)}`}
        actions={
          <Segmented<Span>
            label="Rango"
            value={span}
            onChange={setSpan}
            options={[
              { value: '3', label: '3 meses' },
              { value: '6', label: '6 meses' },
              { value: '12', label: '12 meses' },
            ]}
          />
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label="Ingreso promedio" sub="Por periodo completo">
          <Money cents={avgIncome} decimals="never" />
        </Stat>
        <Stat label="Gasto promedio" sub="Por periodo completo">
          <Money cents={avgExpense} decimals="never" />
        </Stat>
        <Stat label="Tasa de ahorro" sub={rate >= 0.2 ? 'Arriba del 20% recomendado' : 'Meta sugerida: 20%'}>
          <span className={rate < 0 ? 'text-neg' : ''}>{fmtPct(rate, loc)}</span>
        </Stat>
        <Stat label="Mejor periodo" sub={best ? fmtMonth(best.period.start, loc, true) : '—'}>
          {best ? <Money cents={best.income - best.expense} sign decimals="never" /> : '—'}
        </Stat>
      </div>

      <div className="flex flex-col gap-4">
        <ChartCard
          title="Flujo de dinero"
          sub="Lo que entró y salió en cada periodo"
          legend={
            <Legend
              items={[
                { label: 'Ingresos', color: 'var(--c-s3)', value: <Money cents={sum.income} decimals="never" /> },
                { label: 'Gastos', color: 'var(--c-s1)', value: <Money cents={sum.expense} decimals="never" /> },
              ]}
            />
          }
          table={{ head: ['Periodo', 'Ingresos', 'Gastos', 'Neto'], rows: flow.map((f) => [fmtMonth(f.period.start, loc, true), money(f.income), money(f.expense), money(f.income - f.expense, { sign: true })]) }}
        >
          <Columns
            groups={flow.map((f) => ({ label: fmtMonth(f.period.start, loc, true).split(' ')[0], title: fmtMonth(f.period.start, loc), values: [f.income, f.expense] }))}
            series={[
              { label: 'Ingresos', color: 'var(--c-s3)' },
              { label: 'Gastos', color: 'var(--c-s1)' },
            ]}
            ariaLabel={`Ingresos y gastos de los últimos ${n} periodos`}
            height={240}
          />
        </ChartCard>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4">
            <ChartCard
              title="Gasto por categoría"
              sub={comparable ? `Total ${money(sum.expense, { decimals: 'never' })} · comparado con los ${n} meses anteriores` : `Total ${money(sum.expense, { decimals: 'never' })}`}
              table={{ head: ['Categoría', 'Gasto', '% del total'], rows: cats.map((x) => [x.c?.name ?? 'Sin categoría', money(x.v), fmtPct(sum.expense ? x.v / sum.expense : 0, loc)]) }}
            >
              <RankList items={cats} total={sum.expense} color="var(--c-s1)" fallback="Sin categoría" comparable={comparable} empty="Sin gastos en este rango." onOpen={(id) => showTxs({ categoryId: id, from: start, to: end })} />
            </ChartCard>
            <ChartCard
              title="Ingresos por fuente"
              sub={comparable ? `Total ${money(sum.income, { decimals: 'never' })} · comparado con los ${n} meses anteriores` : `Total ${money(sum.income, { decimals: 'never' })}`}
              table={{ head: ['Fuente', 'Ingreso', '% del total'], rows: sourcesRanked.map((x) => [x.c?.name ?? 'Otros ingresos', money(x.v), fmtPct(sum.income ? x.v / sum.income : 0, loc)]) }}
            >
              <RankList items={sourcesRanked} total={sum.income} color="var(--c-s3)" fallback="Otros ingresos" comparable={comparable} empty="Sin ingresos en este rango." onOpen={(id) => showTxs({ categoryId: id, from: start, to: end })} />
            </ChartCard>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <ChartCard title="Dónde más gastas" sub="Comercios y conceptos" table={{ head: ['Comercio', 'Gasto'], rows: merchants.map(([p, v]) => [p, money(v)]) }}>
              {merchants.length ? (
                <ol className="flex flex-col">
                  {merchants.map(([p, v], i) => (
                    <li key={p}>
                      <button type="button" className="row-btn py-2.5" onClick={() => showTxs({ q: p, from: start, to: end })}>
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-raised text-[12px] font-semibold text-mute">{i + 1}</span>
                        <span className="min-w-0 flex-1 line-clamp-2 wrap-break-word font-medium">{p}</span>
                        <Money cents={v} className="font-semibold" decimals="never" />
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-mute">Sin gastos en este rango.</p>
              )}
            </ChartCard>
            <ChartCard title="Calendario de gasto" sub="Últimas 12 semanas; más intenso, más gasto" table={{ head: ['Día', 'Gasto'], rows: [...daily.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 40).map(([d, v]) => [fmtDay(d, loc), money(v)]) }}>
              <Heatmap start={hmStart} end={today} values={daily} ariaLabel="Gasto diario de las últimas 12 semanas" />
            </ChartCard>
          </div>
        </div>

        {sankeyOk ? (
          <ChartCard
            title="De dónde viene y a dónde va"
            sub={sum.bizExpense > 0 ? 'Tus ingresos repartidos entre necesidades, deseos, ahorro y tus negocios' : 'Tus ingresos repartidos entre necesidades, deseos y ahorro'}
            legend={<Legend items={outs.map((o) => ({ label: o.label, color: o.color, value: <Money cents={o.v} decimals="never" /> }))} />}
            table={{ head: ['Desde', 'Hacia', 'Monto'], rows: links.map((l) => [nodes.find((x) => x.id === l.from)?.label ?? '', nodes.find((x) => x.id === l.to)?.label ?? '', money(l.value)]) }}
          >
            <Sankey nodes={nodes} links={links.filter((l) => l.value > 0)} height={380} ariaLabel={`Ingresos de ${money(sum.income)} repartidos: ${outs.map((o) => `${o.label} ${money(o.v)}`).join(', ')}`} />
          </ChartCard>
        ) : null}

        <ChartCard
          title="Proyección a 30 días"
          sub={fc.firstBelow ? `Ojo: podrías quedar en negativo el ${fmtDay(fc.firstBelow, loc)}` : `Saldo más bajo: ${money(fc.min.value, { decimals: 'never' })} el ${fmtDay(fc.min.date, loc)}`}
          table={{ head: ['Fecha', 'Evento', 'Monto'], rows: fc.events.slice(0, 20).map((e) => [fmtDay(e.date, loc), e.name, money(e.amount, { sign: true })]) }}
        >
          <LineArea points={fc.points} markMin height={200} ariaLabel="Saldo proyectado para los próximos 30 días" />
          {fc.events.length ? (
            <ul className="mt-4 divide-y divide-divider text-sm">
              {fc.events.slice(0, 5).map((e, i) => (
                <li key={`${e.date}-${i}`} className="flex justify-between gap-3 py-2">
                  <span className="min-w-0 truncate">
                    <span className="text-mute">{fmtRelDay(e.date, loc, today)} · </span>
                    {e.name}
                  </span>
                  <Money cents={e.amount} sign decimals="never" className={`shrink-0 ${e.amount > 0 ? 'text-pos' : ''}`} />
                </li>
              ))}
            </ul>
          ) : null}
        </ChartCard>
      </div>
    </div>
  )
}

interface Ranked {
  id: string
  v: number
  before: number
  c?: Category
}

/** Totals by category, biggest first, with the previous range beside them. */
function ranked(ctx: Ctx, now: Map<string, number>, before: Map<string, number>): Ranked[] {
  return [...now.entries()].map(([id, v]) => ({ id, v, c: ctx.cat.get(id), before: before.get(id) ?? 0 })).sort((a, b) => b.v - a.v)
}

function delta(now: number, before: number) {
  if (!before) return null
  const d = now / before - 1
  if (Math.abs(d) < 0.03) return null
  return d
}

/** A ranked list of categories: name, amount, a bar to the biggest, share of the total and change. */
function RankList({ items, total, color, fallback, comparable, empty, onOpen }: { items: Ranked[]; total: number; color: string; fallback: string; comparable: boolean; empty: string; onOpen: (id: string) => void }) {
  const loc = useDerived().ctx.s.locale
  if (!items.length) return <p className="text-sm text-mute">{empty}</p>
  const max = items[0].v || 1
  return (
    <ul className="flex flex-col gap-1">
      {items.slice(0, 10).map((x) => {
        const d = comparable ? delta(x.v, x.before) : null
        return (
          <li key={x.id}>
            <button type="button" className="row-btn py-2" onClick={() => onOpen(x.id)}>
              <Tile icon={x.c?.icon ?? 'CircleDashed'} color={x.c?.color} size={32} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[15px] font-medium">{x.c?.name ?? fallback}</span>
                  <Money cents={x.v} className="shrink-0 font-semibold" decimals="never" />
                </span>
                <span className="mt-1.5 flex items-center gap-2">
                  <span className="h-2 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--c-track)' }}>
                    <span className="block h-full rounded-full" style={{ width: `${Math.max(2, (x.v / max) * 100)}%`, background: color }} />
                  </span>
                  <span className="w-[42px] shrink-0 text-right text-[12px] text-mute">{fmtPct(total ? x.v / total : 0, loc)}</span>
                  {comparable ? (
                    <span className="flex w-[54px] shrink-0 items-center justify-end gap-0.5 text-[12px] text-mute">
                      {d !== null ? (
                        <>
                          {d > 0 ? <ArrowUpRight size={13} aria-hidden="true" /> : <ArrowDownRight size={13} aria-hidden="true" />}
                          <span className="sr-only">{d > 0 ? 'subió' : 'bajó'}</span>
                          {fmtPct(Math.abs(d), loc)}
                        </>
                      ) : null}
                    </span>
                  ) : null}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
