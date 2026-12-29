import { useState } from 'react'
import { BadgePercent, Hourglass, Plus, TrendingUp } from 'lucide-react'
import type { Recurring } from '../data/types'
import { store, useData } from '../data/store'
import { openSheet, useDerived } from '../app/state'
import { Money, useMoney } from '../ui/Money'
import { Empty, PageHead, SectionHead, Stat, Tile } from '../ui/bits'
import { Segmented } from '../ui/Field'
import { toast } from '../ui/toast'
import { FREQ_SHORT } from '../data/defaults'
import { diffDays, fmtDay, fmtOn, fmtRelDay, parseISO } from '../lib/dates'
import { fmtPct } from '../lib/money'
import { recurringBase, recurringCurrency } from '../engine/finance'
import { feeCandidates, isFeeFreq } from '../engine/clients'
import { monthlyEquivalent, perYear, priceChanges, recurringFromDetected, type Detected } from '../engine/recurring'
import { DueCard } from './Inicio'

type Tab = 'subs' | 'bills' | 'income' | 'all'

function RecRow({ r }: { r: Recurring }) {
  const { ctx, today } = useDerived()
  const cat = ctx.cat.get(r.categoryId ?? '')
  const raised = r.history.length > 1 && r.history[r.history.length - 1].amount > r.history[r.history.length - 2].amount
  const trial = r.trialEnds && r.trialEnds >= today ? diffDays(r.trialEnds, today) : null
  const currency = recurringCurrency(ctx, r)
  return (
    <li>
      <button type="button" className={`row-btn ${r.active ? '' : 'opacity-55'}`} onClick={() => openSheet({ kind: 'recurring', rec: r })}>
        <Tile icon={r.type === 'income' ? 'Banknote' : (cat?.icon ?? 'Repeat')} color={r.type === 'income' ? 'teal' : (cat?.color ?? 'gray')} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="line-clamp-2 wrap-break-word font-medium">{r.name}</span>
            {raised ? (
              <span className="badge badge-warn shrink-0">
                <TrendingUp size={11} aria-hidden="true" /> Subió
              </span>
            ) : null}
            {trial !== null ? (
              <span className="badge badge-brand shrink-0">
                <Hourglass size={11} aria-hidden="true" /> Prueba: {trial === 0 ? 'hoy' : `${trial} d`}
              </span>
            ) : null}
            {!r.active ? <span className="badge shrink-0">Pausado</span> : null}
          </span>
          <span className="block text-[13px] text-mute">
            {r.active ? `${r.nextDate < today ? `Venció ${fmtRelDay(r.nextDate, ctx.s.locale, today).toLowerCase()}` : fmtRelDay(r.nextDate, ctx.s.locale, today)} · ${FREQ_SHORT[r.freq]}` : `${FREQ_SHORT[r.freq]} · sin cobros`}
          </span>
        </span>
        <span className="text-right">
          <Money cents={r.type === 'income' ? r.amount : -r.amount} currency={currency} sign={r.type === 'income'} className={`block font-semibold ${r.type === 'income' ? 'text-pos' : ''}`} />
          {r.freq !== 'monthly' ? (
            <span className="block text-[12px] text-mute">
              <Money cents={monthlyEquivalent(r)} currency={currency} /> /mes
            </span>
          ) : null}
        </span>
      </button>
    </li>
  )
}

function DetectedCard({ items }: { items: Detected[] }) {
  const data = useData()
  const { ctx } = useDerived()
  const money = useMoney()
  const [all, setAll] = useState(false)
  if (!items.length) return null
  const ignore = (d: Detected) => {
    if (!data.settings) return
    store.saveSettings({ ...data.settings, dismissed: { ...(data.settings.dismissed ?? {}), [`detect:${d.key}`]: Date.now() } })
  }
  const add = (d: Detected) => {
    const r = recurringFromDetected(d)
    store.upsert('recurring', r)
    toast(`${r.name} agregado`, { action: { label: 'Deshacer', run: () => store.remove('recurring', r.id) } })
  }
  const asClient = (d: Detected) => {
    if (!isFeeFreq(d.freq)) return
    const currency = ctx.acc.get(d.accountId)?.currency
    openSheet({ kind: 'client', draft: { name: d.name, amount: d.amount, freq: d.freq, day: parseISO(d.next).getDate(), since: d.next, ...(d.categoryId ? { categoryId: d.categoryId } : {}), ...(currency && currency !== ctx.s.baseCurrency ? { currency } : {}) } })
  }
  return (
    <section className="card" aria-labelledby="det-t">
      <SectionHead id="det-t" title="Encontramos movimientos que se repiten" />
      <p className="-mt-1.5 mb-3 text-sm text-mute">Agrégalos para verlos venir y que «Disponible hoy» los aparte.</p>
      <ul className="divide-y divide-divider">
        {(all ? items : items.slice(0, 3)).map((d) => (
          <li key={d.key} className="flex flex-wrap items-center gap-3 py-3">
            <Tile icon={d.type === 'income' ? 'Banknote' : (ctx.cat.get(d.categoryId ?? '')?.icon ?? 'Repeat')} color={d.type === 'income' ? 'teal' : (ctx.cat.get(d.categoryId ?? '')?.color ?? 'gray')} />
            <div className="min-w-[200px] flex-1">
              <div className="line-clamp-2 wrap-break-word font-medium">{d.name}</div>
              <div className="text-[13px] text-mute">
                {d.type === 'income' ? '+' : ''}{money(d.amount, { currency: ctx.acc.get(d.accountId)?.currency })} · {FREQ_SHORT[d.freq].toLowerCase()} · {d.count} veces · <span className="whitespace-nowrap">último {fmtDay(d.last, ctx.s.locale)}</span>
              </div>
            </div>
            <div className="flex gap-1.5 max-sm:w-full max-sm:pl-[38px]">
              <button type="button" className="btn btn-ghost btn-sm" aria-label={`Ignorar ${d.name}`} onClick={() => ignore(d)}>
                Ignorar
              </button>
              {d.type === 'income' && isFeeFreq(d.freq) ? (
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`${d.name} es un cliente que paga mensualidad`} onClick={() => asClient(d)}>
                  Es un cliente
                </button>
              ) : null}
              <button type="button" className="btn btn-soft btn-sm" aria-label={`Agregar ${d.name}`} onClick={() => add(d)}>
                Agregar
              </button>
            </div>
          </li>
        ))}
      </ul>
      {items.length > 3 && !all ? (
        <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => setAll(true)}>
          Ver los {items.length}
        </button>
      ) : null}
    </section>
  )
}

export function Recurrentes() {
  const data = useData()
  const { ctx, today, detected } = useDerived()
  const s = ctx.s
  const [tab, setTab] = useState<Tab>('all')
  const active = data.recurring.filter((r) => r.active)
  const expenses = active.filter((r) => r.type === 'expense')
  const perMonth = (list: Recurring[]) => list.reduce((a, r) => a + recurringBase(ctx, r, monthlyEquivalent(r)), 0)
  const monthly = perMonth(expenses)
  const subs = expenses.filter((r) => r.subscription)
  const subsMonthly = perMonth(subs)
  const incomeMonthly = perMonth(active.filter((r) => r.type === 'income'))
  const changes = priceChanges(data, today)
  const trials = subs.filter((r) => r.trialEnds && r.trialEnds >= today && diffDays(r.trialEnds, today) <= 7)
  const dismissed = s.dismissed ?? {}
  const det = detected.filter((d) => !dismissed[`detect:${d.key}`])
  const clients = feeCandidates(data).length
  const list = data.recurring
    .filter((r) => (tab === 'subs' ? r.type === 'expense' && r.subscription : tab === 'bills' ? r.type === 'expense' && !r.subscription : tab === 'income' ? r.type === 'income' : true))
    .sort((a, b) => Number(b.active) - Number(a.active) || (a.nextDate < b.nextDate ? -1 : 1))

  return (
    <div>
      <PageHead
        title="Recurrentes"
        sub="Suscripciones, pagos fijos e ingresos que se repiten."
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'recurring' })}>
            <Plus size={16} aria-hidden="true" /> Agregar
          </button>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="Pagos al mes" sub={`${expenses.length} activos`}>
          <Money cents={monthly} decimals="never" />
        </Stat>
        <Stat label="Al año" sub="Lo que suman en 12 meses">
          <Money cents={monthly * 12} decimals="never" />
        </Stat>
        <Stat label="Suscripciones" sub={`${subs.length} · ${fmtPct(monthly ? subsMonthly / monthly : 0, s.locale)} de tus pagos`}>
          <Money cents={subsMonthly} decimals="never" />
        </Stat>
        <Stat label="Ingresos fijos al mes">
          <Money cents={incomeMonthly} decimals="never" className="text-pos" />
        </Stat>
      </div>

      <div className="flex flex-col gap-4">
        {changes.length || trials.length ? (
          <section className="card" aria-labelledby="al-t">
            <SectionHead id="al-t" title="Ojo con esto" />
            <ul className="flex flex-col gap-3">
              {changes.map((c) => (
                <li key={`${c.r.id}-${c.date}`} className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-warn" style={{ background: 'color-mix(in oklab, var(--c-warn) 16%, transparent)' }}>
                    <BadgePercent size={19} aria-hidden="true" />
                  </span>
                  <p className="text-sm">
                    <span className="font-semibold">{c.r.name} subió {fmtPct(c.pct, s.locale)}</span>
                    <span className="block text-mute">
                      De <Money cents={c.from} currency={recurringCurrency(ctx, c.r)} /> a <Money cents={c.to} currency={recurringCurrency(ctx, c.r)} />: <Money cents={perYear(c.r, c.to - c.from)} currency={recurringCurrency(ctx, c.r)} /> más al año.
                    </span>
                  </p>
                </li>
              ))}
              {trials.map((r) => (
                <li key={r.id} className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand text-white">
                    <Hourglass size={18} aria-hidden="true" />
                  </span>
                  <p className="text-sm">
                    <span className="font-semibold">La prueba de {r.name} termina {fmtOn(r.trialEnds as string, s.locale, today)}</span>
                    <span className="block text-mute">
                      Después te cobrarán <Money cents={r.amount} currency={recurringCurrency(ctx, r)} />. Cancélala antes si no la usas.
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <DueCard />
        <DetectedCard items={det} />
        <section className="card" aria-labelledby="lst-t">
          <h2 id="lst-t" className="sr-only">
            Lista de recurrentes
          </h2>
          <div className="scroll-x -mx-5 mb-3 px-5 sm:-mx-6 sm:px-6">
            <Segmented<Tab>
              label="Mostrar"
              value={tab}
              onChange={setTab}
              className="min-w-max"
              options={[
                { value: 'all', label: 'Todos' },
                { value: 'subs', label: 'Suscripciones' },
                { value: 'bills', label: 'Pagos fijos' },
                { value: 'income', label: 'Ingresos' },
              ]}
            />
          </div>
          {list.length ? (
            <ul>
              {list.map((r) => (
                <RecRow key={r.id} r={r} />
              ))}
            </ul>
          ) : (
            <Empty icon="Repeat" title="Nada aquí todavía" body="Agrega alquiler, luz, internet, streaming o tu sueldo. Los verás venir en Inicio y te decimos si suben de precio.">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'recurring', draft: tab === 'income' ? { type: 'income' } : tab === 'subs' ? { subscription: true } : undefined })}>
                <Plus size={16} aria-hidden="true" /> Agregar
              </button>
            </Empty>
          )}
          {clients && (tab === 'all' || tab === 'income') ? (
            <p className="mt-3 border-t border-divider pt-4 text-sm text-mute">
              ¿Alguno de tus ingresos fijos es un cliente que te paga cada mes?{' '}
              <button type="button" className="link" onClick={() => openSheet({ kind: 'feesImport' })}>
                Llévalo a Mensualidades
              </button>{' '}
              y verás quién pagó y quién falta.
            </p>
          ) : null}
        </section>
      </div>
    </div>
  )
}
