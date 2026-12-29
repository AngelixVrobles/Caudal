import { useId, useState } from 'react'
import { ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Plus, Sparkles, TriangleAlert } from 'lucide-react'
import type { BudgetMethod, Category, Group } from '../data/types'
import { store, useData } from '../data/store'
import { openSheet, showTxs, useDerived } from '../app/state'
import { BigMoney, Money, useMoney } from '../ui/Money'
import { Meter, PageHead, SectionHead, Tile } from '../ui/bits'
import { AmountInput, Segmented } from '../ui/Field'
import { toast } from '../ui/toast'
import { SegmentBar } from '../charts/charts'
import { GROUP_LABEL, METHODS } from '../data/defaults'
import { fmtPeriod, shiftPeriod, type Period } from '../lib/dates'
import { fmtPct } from '../lib/money'
import { averages, budgetLines, elapsedShare, isBizCat, niceRound, periodPlan, summarize, type BudgetLine, type Ctx } from '../engine/finance'

function LineRow({ l, share, avg }: { l: BudgetLine; share: number; avg?: number }) {
  const money = useMoney()
  return (
    <li>
      <button type="button" className="row-btn items-start" onClick={() => openSheet({ kind: 'budget', categoryId: l.cat.id })} aria-label={`${l.cat.name}: gastado ${money(l.spent)} de ${money(l.available)}. Editar límite`}>
        <Tile icon={l.cat.icon} color={l.cat.color} size={36} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-medium">{l.cat.name}</span>
            <span className="shrink-0 text-sm">
              {l.available > 0 ? (
                l.left >= 0 ? (
                  <>
                    <Money cents={l.left} className="font-semibold" /> <span className="text-mute">libres</span>
                  </>
                ) : (
                  <span className="font-semibold text-neg">
                    <Money cents={-l.left} /> de más
                  </span>
                )
              ) : (
                <span className="text-mute">Sin límite</span>
              )}
            </span>
          </span>
          <span className="mt-2 block">
            {l.available > 0 ? <Meter value={l.spent} max={l.available} tone={l.pace === 'over' ? 'neg' : l.pace === 'ahead' ? 'warn' : 'brand'} marker={share} /> : <Meter value={0} max={1} />}
          </span>
          <span className="mt-1.5 flex justify-between gap-2 text-[13px] text-mute">
            <span>
              <Money cents={l.spent} /> de <Money cents={l.available} />
              {l.carry ? (
                <span>
                  {' '}
                  (incluye <Money cents={l.carry} sign /> acumulado)
                </span>
              ) : null}
            </span>
            {l.pace === 'ahead' ? (
              <span className="flex items-center gap-1 text-warn">
                <TriangleAlert size={13} aria-hidden="true" /> Vas rápido
              </span>
            ) : l.pace === 'over' ? (
              <span className="flex items-center gap-1 text-neg">
                <CircleAlert size={13} aria-hidden="true" /> Excedido
              </span>
            ) : avg ? (
              <span>
                Promedio <Money cents={avg} />
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  )
}

function GroupedLines({ lines, share, avg }: { lines: BudgetLine[]; share: number; avg: Map<string, number> }) {
  const groups: Group[] = ['needs', 'wants', 'savings']
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => {
        const ls = lines.filter((l) => l.cat.group === g)
        if (!ls.length) return null
        const spent = ls.reduce((s, l) => s + l.spent, 0)
        const avail = ls.reduce((s, l) => s + Math.max(0, l.available), 0)
        return (
          <section key={g} className="card" aria-labelledby={`g-${g}`}>
            <SectionHead
              id={`g-${g}`}
              title={GROUP_LABEL[g]}
              action={
                <span className="text-sm text-mute">
                  <Money cents={spent} className="font-semibold text-ink" /> de <Money cents={avail} />
                </span>
              }
            />
            <ul>
              {ls.map((l) => (
                <LineRow key={l.cat.id} l={l} share={share} avg={avg.get(l.cat.id)} />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function Unbudgeted({ cats, avg }: { cats: Category[]; avg: Map<string, number> }) {
  if (!cats.length) return null
  return (
    <section className="card" aria-labelledby="unb-t">
      <SectionHead id="unb-t" title="Sin límite" />
      <ul className="flex flex-wrap gap-2">
        {cats.map((c) => (
          <li key={c.id}>
            <button type="button" className="chip" onClick={() => openSheet({ kind: 'budget', categoryId: c.id })}>
              <Plus size={14} aria-hidden="true" /> {c.name}
              {avg.get(c.id) ? (
                <span className="text-mute">
                  {' '}
                  · <Money cents={avg.get(c.id) ?? 0} decimals="never" />
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function FlexView({ p, isCurrent }: { p: Period; isCurrent: boolean }) {
  const data = useData()
  const { ctx, sts } = useDerived()
  const money = useMoney()
  const fid = useId()
  const s = ctx.s
  const plan = periodPlan(ctx, p)
  const sum = summarize(ctx, p.start, p.end)
  const avg = averages(ctx, 3)
  const [edit, setEdit] = useState(false)
  const [val, setVal] = useState<number | null>(s.flexBudget ?? (sts.flexBudget || null))
  const flexBudget = isCurrent ? sts.flexBudget : (s.flexBudget ?? 0)
  const flexSpent = plan.flexSpent
  const limited = isCurrent ? sts.basis === 'plan' : flexBudget > 0
  const over = limited && flexSpent > flexBudget
  const share = elapsedShare(p, ctx.today)
  const suggested = avg.ownExpense > 0 ? niceRound(Math.max(0, avg.ownExpense - (avg.byCat.get('vivienda') ?? 0) - sumFixed(ctx, avg.byCat))) : 0
  const flexCats = [...sum.byCat.entries()]
    .map(([id, v]) => ({ c: ctx.cat.get(id), v }))
    .filter((x) => x.c && x.c.flex !== 'fixed' && x.c.group !== 'savings' && !isBizCat(ctx, x.c))
    .sort((a, b) => b.v - a.v)
  const saveFlex = () => {
    if (!data.settings) return
    const prev = data.settings
    store.saveSettings({ ...data.settings, flexBudget: val ?? undefined })
    setEdit(false)
    toast('Límite flexible guardado', { action: { label: 'Deshacer', run: () => store.saveSettings(prev) } })
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <section className="card @container" aria-labelledby="fx-fixed">
          <h2 id="fx-fixed" className="eyebrow">
            Pagos fijos
          </h2>
          <BigMoney fit cents={plan.billsPaid + plan.billsUpcoming} className="mt-2 block [--max:32px]" decimals={false} />
          <p className="mt-1 text-sm text-mute">
            <Money cents={plan.billsPaid} /> pagados · <Money cents={plan.billsUpcoming} /> por pagar
          </p>
        </section>
        <section className="card @container" aria-labelledby="fx-save">
          <h2 id="fx-save" className="eyebrow">
            Ahorro para metas
          </h2>
          <BigMoney fit cents={plan.savingsPlan} className="mt-2 block [--max:32px]" decimals={false} />
          <p className="mt-1 text-sm text-mute">
            <Money cents={plan.savingsDone} /> aportados este periodo
          </p>
        </section>
        <section className="card @container" aria-labelledby="fx-flex">
          <div className="flex items-start justify-between gap-2">
            <h2 id="fx-flex" className="eyebrow">
              Flexible
            </h2>
            {!edit ? (
              <button type="button" className="link text-sm" onClick={() => setEdit(true)}>
                {limited ? 'Cambiar límite' : 'Poner límite'}
              </button>
            ) : null}
          </div>
          {edit ? (
            <div className="mt-2 flex flex-col gap-2">
              <label htmlFor={`${fid}-flex`} className="sr-only">
                Límite flexible mensual
              </label>
              <AmountInput id={`${fid}-flex`} value={val} onChange={setVal} autoFocus />
              {suggested ? (
                <button type="button" className="link self-start text-sm" onClick={() => setVal(suggested)}>
                  Usar sugerido: {money(suggested)}
                </button>
              ) : null}
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary btn-sm" onClick={saveFlex}>
                  Guardar
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <>
              <BigMoney fit cents={limited ? Math.abs(flexBudget - flexSpent) : flexSpent} className={`mt-2 block [--max:32px] ${over ? 'text-neg' : ''}`} decimals={false} />
              <p className="mt-1 text-sm text-mute">
                {!limited ? (
                  'gastado, sin un límite'
                ) : over ? (
                  <>
                    de más · gastaste <Money cents={flexSpent} /> de <Money cents={flexBudget} />
                  </>
                ) : (
                  <>
                    libres de <Money cents={flexBudget} /> · gastado <Money cents={flexSpent} />
                  </>
                )}
              </p>
              {limited ? (
                <div className="mt-3">
                  <Meter value={flexSpent} max={flexBudget} tone={over ? 'neg' : 'brand'} marker={isCurrent ? share : undefined} label="Gasto flexible" />
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
      <section className="card" aria-labelledby="fx-cats">
        <SectionHead id="fx-cats" title="En qué se va lo flexible" />
        {flexCats.length ? (
          <ul className="flex flex-col gap-3">
            {flexCats.slice(0, 12).map(({ c, v }) => {
              const a = avg.byCat.get(c!.id) ?? 0
              const diff = a > 0 ? v / a - 1 : 0
              return (
                <li key={c!.id}>
                  <button type="button" className="row-btn" onClick={() => showTxs({ categoryId: c!.id, from: p.start, to: p.end })}>
                    <Tile icon={c!.icon} color={c!.color} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c!.name}</span>
                      <span className="block text-[13px] text-mute">{a > 0 ? (isCurrent ? `Promedio ${money(a, { decimals: 'never' })}` : `${diff >= 0 ? '+' : ''}${fmtPct(diff, s.locale)} vs. promedio`) : 'Sin historial'}</span>
                    </span>
                    <Money cents={v} className="font-semibold" />
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-mute">Sin gastos flexibles en este periodo.</p>
        )}
      </section>
    </div>
  )
}

function sumFixed(ctx: Ctx, byCat: Map<string, number>): number {
  let s = 0
  for (const c of ctx.data.categories) if (c.kind === 'expense' && (c.flex === 'fixed' || c.group === 'savings') && c.id !== 'vivienda' && !isBizCat(ctx, c)) s += byCat.get(c.id) ?? 0
  return s
}

function SplitView({ p }: { p: Period }) {
  const data = useData()
  const { ctx } = useDerived()
  const s = ctx.s
  const plan = periodPlan(ctx, p)
  const sum = summarize(ctx, p.start, p.end)
  // What the businesses spend comes off before the three bags.
  const income = plan.plannedIncome - plan.bizCosts || sum.income - sum.bizExpense
  const [split, setSplit] = useState(s.split)
  const dirty = split.needs !== s.split.needs || split.wants !== s.split.wants || split.savings !== s.split.savings
  const savingsDone = sum.byGroup.savings + plan.savingsDone
  const buckets: { key: Group; label: string; pct: number; actual: number; color: string }[] = [
    { key: 'needs', label: 'Necesidades', pct: split.needs, actual: sum.byGroup.needs, color: 'var(--c-s1)' },
    { key: 'wants', label: 'Deseos', pct: split.wants, actual: sum.byGroup.wants, color: 'var(--c-s2)' },
    { key: 'savings', label: 'Ahorro', pct: split.savings, actual: savingsDone, color: 'var(--c-s3)' },
  ]
  const setPart = (k: 'needs' | 'wants' | 'savings', v: number) => {
    const others = (['needs', 'wants', 'savings'] as const).filter((x) => x !== k)
    const rest = 100 - v
    const cur = split[others[0]] + split[others[1]] || 1
    const a = Math.round((split[others[0]] / cur) * rest)
    setSplit({ ...split, [k]: v, [others[0]]: a, [others[1]]: rest - a })
  }
  return (
    <div className="flex flex-col gap-4">
      <section className="card" aria-labelledby="sp-t">
        <SectionHead id="sp-t" title="Tu ingreso, en tres bolsas" action={<span className="text-sm text-mute">Ingreso <Money cents={income} className="font-semibold text-ink" /></span>} />
        <SegmentBar parts={buckets.map((b) => ({ label: b.label, value: b.pct, color: b.color }))} ariaLabel={`Reparto: necesidades ${split.needs}%, deseos ${split.wants}%, ahorro ${split.savings}%`} />
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          {buckets.map((b) => {
            const target = Math.round((income * b.pct) / 100)
            const over = b.key !== 'savings' && b.actual > target
            return (
              <div key={b.key} className="rounded-[20px] bg-raised p-4">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} aria-hidden="true" />
                  <span className="font-semibold">{b.label}</span>
                  <span className="ml-auto text-sm text-mute">{b.pct}%</span>
                </div>
                <div className="mt-3 text-[22px] font-semibold">
                  <Money cents={b.actual} /> <span className="text-sm font-normal text-mute">de <Money cents={target} /></span>
                </div>
                <div className="mt-2">
                  <Meter value={b.actual} max={target} tone={over ? 'neg' : b.key === 'savings' && b.actual >= target ? 'pos' : 'brand'} label={`${b.label}: ${b.actual} de ${target}`} />
                </div>
                <label className="mt-4 block text-[13px] text-mute">
                  Ajustar porcentaje
                  <input type="range" min={0} max={90} step={5} value={b.pct} onChange={(e) => setPart(b.key as 'needs' | 'wants' | 'savings', Number(e.target.value))} className="mt-1 w-full accent-[#3d5cf5]" />
                </label>
              </div>
            )
          })}
        </div>
        {dirty ? (
          <div className="mt-4 flex gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => data.settings && (store.saveSettings({ ...data.settings, split }), toast('Reparto guardado'))}>
              Guardar reparto
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSplit(s.split)}>
              Descartar
            </button>
          </div>
        ) : null}
      </section>
    </div>
  )
}

export function Presupuesto() {
  const data = useData()
  const { ctx } = useDerived()
  const s = ctx.s
  const [offset, setOffset] = useState(0)
  const p = offset ? shiftPeriod(ctx.period, offset, s.startDay) : ctx.period
  const isCurrent = offset === 0
  const lines = budgetLines(ctx, p)
  const share = isCurrent ? elapsedShare(p, ctx.today) : 1
  const avg = averages(ctx, 3).byCat
  const budgeted = lines.filter((l) => l.available > 0 || l.budget > 0)
  const spentNoBudget = lines.filter((l) => !l.budget && !l.carry)
  const unbudgetedCats = data.categories.filter((c) => c.kind === 'expense' && !c.archived && !isBizCat(ctx, c) && !data.budgets[c.id] && (avg.get(c.id) ?? 0) > 0 && !lines.some((l) => l.cat.id === c.id && l.budget))
  const totalBudget = budgeted.reduce((a, l) => a + l.available, 0)
  const totalSpent = lines.reduce((a, l) => a + l.spent, 0)
  const plan = periodPlan(ctx, p)
  const goalsMonthly = plan.savingsPlan
  const toAssign = plan.plannedIncome - plan.bizCosts - lines.reduce((a, l) => a + l.budget, 0) - goalsMonthly

  const setMethod = (m: BudgetMethod) => {
    if (!data.settings || m === s.method) return
    const prev = data.settings
    store.saveSettings({ ...data.settings, method: m })
    toast(`Método: ${METHODS.find((x) => x.id === m)?.name}`, { action: { label: 'Deshacer', run: () => store.saveSettings(prev) } })
  }
  const suggest = () => {
    const items = data.categories
      .filter((c) => c.kind === 'expense' && !c.archived && !isBizCat(ctx, c) && !data.budgets[c.id] && (avg.get(c.id) ?? 0) > 0)
      .map((c) => ({ kind: 'budgets' as const, item: { categoryId: c.id, amount: niceRound(avg.get(c.id) ?? 0) } }))
    if (!items.length) {
      toast('Necesitamos al menos un mes de gastos para sugerir', { tone: 'info' })
      return
    }
    store.bulk({ lists: items })
    toast(`Sugerimos ${items.length} límites según tu promedio`, { action: { label: 'Deshacer', run: () => store.bulk({ removes: items.map((i) => ({ kind: 'budgets' as const, id: i.item.categoryId })) }) } })
  }

  return (
    <div>
      <PageHead
        title="Presupuesto"
        sub={
          <span className="inline-flex items-center gap-1">
            <button type="button" className="icon-btn -ml-3 h-9 w-9" onClick={() => setOffset(offset - 1)} aria-label="Periodo anterior">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <span className="min-w-[120px] text-center font-semibold text-ink" aria-live="polite">
              {fmtPeriod(p, s.locale, s.startDay)}
            </span>
            <button type="button" className="icon-btn h-9 w-9" onClick={() => setOffset(offset + 1)} aria-label="Periodo siguiente" disabled={offset >= 1}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
            {!isCurrent ? (
              <button type="button" className="link ml-1 text-sm" onClick={() => setOffset(0)}>
                Hoy
              </button>
            ) : null}
          </span>
        }
        actions={
          s.method !== 'flex' && s.method !== '503020' ? (
            <button type="button" className="btn btn-soft btn-sm" onClick={suggest}>
              <Sparkles size={16} aria-hidden="true" /> Sugerir límites
            </button>
          ) : null
        }
      />
      <div className="scroll-x -mx-4 mb-5 px-4">
        <Segmented<BudgetMethod> label="Método de presupuesto" value={s.method} onChange={setMethod} options={METHODS.map((m) => ({ value: m.id, label: m.name }))} className="min-w-max" />
      </div>
      <p className="-mt-2 mb-5 max-w-[70ch] text-sm text-mute">{METHODS.find((m) => m.id === s.method)?.desc}</p>

      {s.method === 'flex' ? (
        <FlexView p={p} isCurrent={isCurrent} />
      ) : s.method === '503020' ? (
        <div className="flex flex-col gap-4">
          <SplitView p={p} />
          <GroupedLines lines={lines} share={share} avg={avg} />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {s.method === 'zero' ? (
            <section className="card flex flex-wrap items-center gap-4" aria-labelledby="zb-t">
              <span className={`grid h-12 w-12 place-items-center rounded-full ${toAssign === 0 ? 'text-pos' : toAssign > 0 ? 'text-warn' : 'text-neg'}`} style={{ background: `color-mix(in oklab, var(--c-${toAssign === 0 ? 'pos' : toAssign > 0 ? 'warn' : 'neg'}) 16%, transparent)` }}>
                {toAssign === 0 ? <CircleCheck size={24} aria-hidden="true" /> : <TriangleAlert size={24} aria-hidden="true" />}
              </span>
              <div className="@container flex-1">
                <h2 id="zb-t" className="eyebrow">
                  Por asignar
                </h2>
                <BigMoney fit cents={toAssign} className={`[--max:34px] ${toAssign < 0 ? 'text-neg' : ''}`} decimals={false} />
                <p className="text-sm text-mute">
                  {toAssign === 0 ? 'Cada peso tiene una tarea. Así se hace.' : toAssign > 0 ? 'Asígnalo a una categoría o a una meta.' : 'Asignaste más de lo que vas a recibir.'} Ingreso <Money cents={plan.plannedIncome} />
                  {plan.bizCosts ? (
                    <>
                      {' '}
                      · gastos de negocios <Money cents={plan.bizCosts} />
                    </>
                  ) : null}{' '}
                  · metas <Money cents={goalsMonthly} />
                </p>
              </div>
            </section>
          ) : null}
          <div className="grid grid-cols-3 gap-2">
            <div className="card-tight">
              <div className="eyebrow">Límite</div>
              <Money cents={totalBudget} className="mt-1 block text-[18px] font-semibold" decimals="never" />
            </div>
            <div className="card-tight">
              <div className="eyebrow">Gastado</div>
              <Money cents={totalSpent} className="mt-1 block text-[18px] font-semibold" decimals="never" />
            </div>
            <div className="card-tight">
              <div className="eyebrow">Disponible</div>
              <Money cents={totalBudget - totalSpent} className={`mt-1 block text-[18px] font-semibold ${totalBudget - totalSpent < 0 ? 'text-neg' : 'text-pos'}`} decimals="never" />
            </div>
          </div>
          {budgeted.length ? (
            <GroupedLines lines={budgeted} share={share} avg={avg} />
          ) : (
            <section className="card text-center">
              <h2 className="text-lg">Aún no tienes límites</h2>
              <p className="mx-auto mt-1 max-w-[46ch] text-sm text-mute">Te sugerimos uno por categoría según lo que sueles gastar. Luego ajustas los que quieras.</p>
              <button type="button" className="btn btn-primary btn-sm mt-4" onClick={suggest}>
                <Sparkles size={16} aria-hidden="true" /> Sugerir límites
              </button>
            </section>
          )}
          {spentNoBudget.length ? (
            <section className="card" aria-labelledby="nb-t">
              <SectionHead id="nb-t" title="Gastos sin límite este periodo" />
              <ul>
                {spentNoBudget.map((l) => (
                  <LineRow key={l.cat.id} l={l} share={share} avg={avg.get(l.cat.id)} />
                ))}
              </ul>
            </section>
          ) : null}
          <Unbudgeted cats={unbudgetedCats.filter((c) => !spentNoBudget.some((l) => l.cat.id === c.id))} avg={avg} />
        </div>
      )}
    </div>
  )
}
