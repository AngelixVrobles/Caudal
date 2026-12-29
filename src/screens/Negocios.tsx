import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { Business, Category } from '../data/types'
import { useData } from '../data/store'
import { go, openSheet, showTxs, useDerived } from '../app/state'
import { Money, useMoney } from '../ui/Money'
import { Empty, PageHead, Stat, Tile } from '../ui/bits'
import { Columns, Legend } from '../charts/charts'
import { fmtMonth, fmtPeriod, shiftPeriod, type Period } from '../lib/dates'
import { norm } from '../lib/text'
import { cashflow, summarize, type BizTotals, type FlowPoint } from '../engine/finance'
import { feeMonth } from '../engine/clients'
import { isOwed, leftOf } from '../engine/owed'

const NONE: BizTotals = { income: 0, expense: 0, byCat: new Map() }

/** "noviembre", for a sentence. */
const monthWord = (p: Period, loc: string) => new Intl.DateTimeFormat(loc, { month: 'long' }).format(new Date(`${p.start}T12:00:00`))

/** A business's own categories, income first, then by what moved this period. */
function catsOf(b: Business, cats: Category[], t: BizTotals, archived: boolean): Category[] {
  return cats
    .filter((c) => c.businessId === b.id && (archived || !c.archived || (t.byCat.get(c.id) ?? 0) > 0))
    .sort((x, y) => (x.kind === y.kind ? (t.byCat.get(y.id) ?? 0) - (t.byCat.get(x.id) ?? 0) || x.order - y.order : x.kind === 'income' ? -1 : 1))
}

function BusinessCard({ b, p, flow, prev }: { b: Business; p: Period; flow: FlowPoint[]; prev: BizTotals }) {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const loc = ctx.s.locale
  const [table, setTable] = useState(false)
  const t = flow[flow.length - 1].biz.get(b.id) ?? NONE
  const profit = t.income - t.expense
  const before = prev.income - prev.expense
  const cats = catsOf(b, data.categories, t, !!b.archived)
  const incomeCat = cats.find((c) => c.kind === 'income' && !c.archived)
  const expenseCat = cats.find((c) => c.kind === 'expense' && !c.archived)
  const prevP = shiftPeriod(p, -1, ctx.s.startDay)
  const series = flow.map((f) => ({ f, t: f.biz.get(b.id) ?? NONE }))
  // Sold on credit and not paid yet: it shows up as income only when it comes in.
  const mine = new Set(cats.map((c) => c.id))
  const pending = data.receivables.filter((r) => r.kind === 'sale' && r.categoryId && mine.has(r.categoryId) && isOwed(r, today))
  const owed = pending.reduce((s, r) => s + leftOf(r), 0)
  const who = new Set(pending.map((r) => norm(r.person)))
  // The clients whose fees come in here, this month.
  const fees = feeMonth({ clients: data.clients.filter((c) => c.categoryId && mine.has(c.categoryId)), receivables: data.receivables }, ctx.s, today, today)
  // The categories made with the business carry its name: here they are just its income and its costs.
  const label = (c: Category) => (norm(c.name) === norm(b.name) ? (c.kind === 'income' ? 'Ingresos' : 'Gastos') : c.name)
  return (
    <li className="card flex flex-col">
      <div className="flex items-start gap-3">
        <Tile icon={b.icon} color={b.color} size={44} />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-[19px] leading-snug [overflow-wrap:anywhere]">
            {b.name}
          </h2>
          <p className="text-sm text-mute">Ganancia</p>
        </div>
        <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'business', business: b })} aria-label={`Editar ${b.name}`}>
          Editar
        </button>
      </div>
      <p className="mt-3">
        <Money cents={profit} sign={profit !== 0} decimals="never" tone="auto" className="display text-[30px]" />
      </p>
      <p className="mt-1 text-sm text-mute">
        En {monthWord(prevP, loc)}: <Money cents={before} sign={before !== 0} decimals="never" />
      </p>
      {owed ? (
        <button type="button" className="link mt-1 self-start text-sm" onClick={() => go('medeben')}>
          Por cobrar: <Money cents={owed} decimals="never" /> de {who.size === 1 ? pending[0].person : `${who.size} personas`}
        </button>
      ) : null}
      {fees.count ? (
        <button type="button" className="link mt-1 self-start text-sm" onClick={() => go('mensualidades')}>
          Mensualidades de este mes: {fees.paid} de {fees.count} pagadas
        </button>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Legend
          items={[
            { label: 'Ingresos', color: 'var(--c-s3)', value: <Money cents={t.income} decimals="never" /> },
            { label: 'Gastos', color: 'var(--c-s1)', value: <Money cents={t.expense} decimals="never" /> },
          ]}
        />
        <button type="button" className="chip" aria-pressed={table} onClick={() => setTable(!table)}>
          {table ? 'Ver gráfica' : 'Ver tabla'}
        </button>
      </div>
      <div className="mt-3">
        {table ? (
          <div className="scroll-x -mx-1">
            <table className="w-full min-w-[300px] text-left text-sm">
              <caption className="sr-only">Ingresos, gastos y ganancia de {b.name} por periodo</caption>
              <thead>
                <tr className="text-mute">
                  <th className="px-1 py-2 font-semibold">Periodo</th>
                  <th className="px-1 py-2 text-right font-semibold">Ingresos</th>
                  <th className="px-1 py-2 text-right font-semibold">Gastos</th>
                  <th className="px-1 py-2 text-right font-semibold">Ganancia</th>
                </tr>
              </thead>
              <tbody>
                {series.map(({ f, t: x }) => (
                  <tr key={f.period.key} className="border-t border-divider">
                    <td className="px-1 py-2">{fmtMonth(f.period.start, loc, true)}</td>
                    <td className="num money-sensitive px-1 py-2 text-right">{money(x.income)}</td>
                    <td className="num money-sensitive px-1 py-2 text-right">{money(x.expense)}</td>
                    <td className="num money-sensitive px-1 py-2 text-right">{money(x.income - x.expense, { sign: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Columns
            groups={series.map(({ f, t: x }) => ({ label: fmtMonth(f.period.start, loc, true).split(' ')[0], title: fmtMonth(f.period.start, loc), values: [x.income, x.expense] }))}
            series={[
              { label: 'Ingresos', color: 'var(--c-s3)' },
              { label: 'Gastos', color: 'var(--c-s1)' },
            ]}
            ariaLabel={`Ingresos y gastos de ${b.name} en los últimos ${series.length} periodos`}
            height={160}
          />
        )}
      </div>

      <h3 className="eyebrow mt-5 mb-1">Categorías</h3>
      {cats.length ? (
        <ul>
          {cats.map((c) => {
            const v = t.byCat.get(c.id) ?? 0
            return (
              <li key={c.id}>
                <button type="button" className="row-btn py-2" onClick={() => showTxs({ categoryId: c.id, from: p.start, to: p.end })}>
                  <Tile icon={c.icon} color={c.color} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{label(c)}</span>
                    {label(c) !== c.name || c.archived ? <span className="block truncate text-[12px] text-mute">{[label(c) !== c.name ? c.name : null, c.archived ? 'Archivada' : null].filter(Boolean).join(' · ')}</span> : null}
                  </span>
                  <Money cents={c.kind === 'income' ? v : -v} sign={c.kind === 'income' && v > 0} decimals="never" className={`font-semibold ${v === 0 ? 'text-mute' : c.kind === 'income' ? 'text-pos' : ''}`} />
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-sm text-mute">Este negocio aún no tiene categorías.</p>
      )}
      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-3">
        <button type="button" className="link text-sm" onClick={() => openSheet({ kind: 'category', draft: { businessId: b.id } })}>
          Agregar categoría
        </button>
        {!b.archived && incomeCat ? (
          <button type="button" className="link text-sm" aria-label={`Anotar venta fiada de ${b.name}`} onClick={() => openSheet({ kind: 'owed', draft: { kind: 'sale', categoryId: incomeCat.id } })}>
            Anotar venta fiada
          </button>
        ) : null}
      </div>

      {!b.archived ? (
        <div className="mt-auto flex gap-2 pt-4">
          <button type="button" className="btn btn-soft btn-sm flex-1" aria-label={`Anotar ingreso de ${b.name}`} onClick={() => openSheet({ kind: 'tx', draft: { type: 'income', ...(incomeCat ? { categoryId: incomeCat.id } : {}) } })}>
            Anotar ingreso
          </button>
          <button type="button" className="btn btn-soft btn-sm flex-1" aria-label={`Anotar gasto de ${b.name}`} onClick={() => openSheet({ kind: 'tx', draft: { type: 'expense', ...(expenseCat ? { categoryId: expenseCat.id } : {}) } })}>
            Anotar gasto
          </button>
        </div>
      ) : null}
    </li>
  )
}

export function Negocios() {
  const data = useData()
  const { ctx } = useDerived()
  const s = ctx.s
  const [offset, setOffset] = useState(0)
  const [showArchived, setShowArchived] = useState(false)
  const p = offset ? shiftPeriod(ctx.period, offset, s.startDay) : ctx.period
  const prevP = shiftPeriod(p, -1, s.startDay)
  const flow = cashflow(ctx, 6, p)
  const prev = summarize(ctx, prevP.start, prevP.end)
  const cur = flow[flow.length - 1]
  const active = data.businesses.filter((b) => !b.archived)
  const archived = data.businesses.filter((b) => b.archived)
  let income = 0
  let expense = 0
  for (const b of active) {
    const t = cur.biz.get(b.id)
    if (!t) continue
    income += t.income
    expense += t.expense
  }
  const profit = income - expense
  const newBiz = () => openSheet({ kind: 'business' })

  return (
    <div>
      <PageHead
        title="Negocios"
        sub={
          data.businesses.length ? (
            <span className="inline-flex items-center gap-1">
              <button type="button" className="icon-btn -ml-3 h-9 w-9" onClick={() => setOffset(offset - 1)} aria-label="Periodo anterior">
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <span className="min-w-[120px] text-center font-semibold text-ink" aria-live="polite">
                {fmtPeriod(p, s.locale, s.startDay)}
              </span>
              <button type="button" className="icon-btn h-9 w-9" onClick={() => setOffset(offset + 1)} aria-label="Periodo siguiente" disabled={offset >= 0}>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
              {offset ? (
                <button type="button" className="link ml-1 text-sm" onClick={() => setOffset(0)}>
                  Hoy
                </button>
              ) : null}
            </span>
          ) : (
            'Lo que entra, lo que gastas y lo que te queda de cada uno.'
          )
        }
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={newBiz}>
            <Plus size={16} aria-hidden="true" /> Nuevo negocio
          </button>
        }
      />
      {active.length ? (
        <>
          <div className="mb-2 grid grid-cols-2 gap-2 md:grid-cols-3">
            <Stat label="Ingresos">
              <Money cents={income} decimals="never" />
            </Stat>
            <Stat label="Gastos">
              <Money cents={expense} decimals="never" />
            </Stat>
            <div className="col-span-2 md:col-span-1">
              <Stat label="Ganancia" sub={active.length > 1 ? `De tus ${active.length} negocios` : undefined}>
                <Money cents={profit} sign={profit !== 0} decimals="never" tone="auto" />
              </Stat>
            </div>
          </div>
          <p className="mb-4 text-sm text-mute">Lo que gastan tus negocios sale de lo que venden: no te baja el «Disponible hoy».</p>
          <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {active.map((b) => (
              <BusinessCard key={b.id} b={b} p={p} flow={flow} prev={prev.biz.get(b.id) ?? NONE} />
            ))}
          </ul>
        </>
      ) : (
        <div className="card">
          <Empty
            icon="Store"
            title="Tus negocios, cada uno con su ganancia"
            body="Un colmado, la venta de pollos, tus trabajos por encargo… Mira cuánto entra, cuánto gastas y cuánto te queda en cada uno, aparte de tus gastos personales."
          >
            <button type="button" className="btn btn-primary btn-sm" onClick={newBiz}>
              <Plus size={16} aria-hidden="true" /> Crear negocio
            </button>
          </Empty>
        </div>
      )}
      {archived.length ? (
        <div className="mt-6">
          <button type="button" className="link text-sm" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? 'Ocultar archivados' : `Ver archivados (${archived.length})`}
          </button>
          {showArchived ? (
            <ul className="mt-3 grid grid-cols-1 gap-4 opacity-80 lg:grid-cols-2">
              {archived.map((b) => (
                <BusinessCard key={b.id} b={b} p={p} flow={flow} prev={prev.biz.get(b.id) ?? NONE} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
