import { useState } from 'react'
import { ArrowLeftRight, ChevronRight, List, Plus, Scale } from 'lucide-react'
import type { Account } from '../data/types'
import { useData } from '../data/store'
import { go, openSheet, showTxs, useDerived } from '../app/state'
import { BigMoney, Money } from '../ui/Money'
import { Avatar, Empty, Meter, PageHead, SectionHead, Stat, Tile } from '../ui/bits'
import { ChartCard, LineArea } from '../charts/charts'
import { accountTypeInfo, isDebtType } from '../data/defaults'
import { fmtMonth } from '../lib/dates'
import { netWorthSeries, toBase } from '../engine/finance'
import { debtors } from '../engine/owed'

function AccountRow({ a }: { a: Account }) {
  const { bal, ctx } = useDerived()
  const b = bal.get(a.id) ?? 0
  const debt = isDebtType(a.type)
  const used = debt ? Math.max(0, -b) : 0
  const util = a.creditLimit ? used / a.creditLimit : 0
  const foreign = a.currency !== ctx.s.baseCurrency
  return (
    <li className="py-1">
      <div className="flex items-center gap-1">
        <button type="button" className="row-btn flex-1" onClick={() => openSheet({ kind: 'account', account: a })}>
          <Tile icon={a.icon} color={a.color} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 wrap-break-word font-medium">{a.name}</span>
            <span className="block truncate text-[13px] text-mute">
              {[a.dueDay ? `Paga el día ${a.dueDay}` : '', accountTypeInfo(a.type).label, foreign ? a.currency : ''].filter(Boolean).join(' · ')}
            </span>
          </span>
          <span className="text-right">
            <Money cents={debt ? -used : b} currency={a.currency} className={`block font-semibold ${b < 0 && !debt ? 'text-neg' : ''}`} />
            {foreign ? (
              <span className="block text-[12px] text-mute">
                ≈ <Money cents={toBase(ctx, b, a.currency)} />
              </span>
            ) : null}
          </span>
        </button>
        <button type="button" className="icon-btn shrink-0 text-mute" aria-label={`Movimientos de ${a.name}`} onClick={() => showTxs({ accountId: a.id })}>
          <List size={18} aria-hidden="true" />
        </button>
      </div>
      {a.type === 'credit' && a.creditLimit ? (
        <div className="mb-2 ml-[52px] mr-12">
          <Meter value={used} max={a.creditLimit} tone={util > 0.5 ? 'neg' : util > 0.3 ? 'warn' : 'brand'} label={`Uso de la línea de ${a.name}: ${Math.round(util * 100)}%`} height={6} />
          <div className="mt-1 flex justify-between text-[12px] text-mute">
            <span>Usas {Math.round(util * 100)}%</span>
            <span>
              Disponible <Money cents={Math.max(0, a.creditLimit - used)} currency={a.currency} />
            </span>
          </div>
        </div>
      ) : null}
    </li>
  )
}

export function Cuentas() {
  const data = useData()
  const { worth, ctx, bal, today } = useDerived()
  const [showArchived, setShowArchived] = useState(false)
  const live = data.accounts.filter((a) => !a.archived)
  const archived = data.accounts.filter((a) => a.archived)
  const daily = live.filter((a) => a.liquid)
  const saving = live.filter((a) => !a.liquid && !isDebtType(a.type))
  const debts = live.filter((a) => isDebtType(a.type))
  const series = netWorthSeries(ctx, 12)
  const loc = ctx.s.locale
  const first = series[0]
  const change = first ? worth.net - first.value : 0
  const owedBy = debtors(data.receivables, today)

  const group = (title: string, list: Account[], id: string) =>
    list.length ? (
      <section className="card" aria-labelledby={id}>
        <SectionHead
          id={id}
          title={title}
          action={<Money cents={list.reduce((s, a) => s + toBase(ctx, bal.get(a.id) ?? 0, a.currency), 0)} className="font-semibold" />}
        />
        <ul>
          {list.map((a) => (
            <AccountRow key={a.id} a={a} />
          ))}
        </ul>
      </section>
    ) : null

  return (
    <div>
      <PageHead
        title="Cuentas"
        sub={live.length ? `${live.length} ${live.length === 1 ? 'cuenta' : 'cuentas'}` : 'Tus bancos, efectivo, tarjetas y deudas.'}
        actions={
          <>
            {live.length > 1 ? (
              <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'tx', draft: { type: 'transfer' } })}>
                <ArrowLeftRight size={16} aria-hidden="true" /> Transferir
              </button>
            ) : null}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'account' })}>
              <Plus size={16} aria-hidden="true" /> Nueva cuenta
            </button>
          </>
        }
      />
      {live.length ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.4fr]">
            <section className="card @container" aria-labelledby="nw-h">
              <h2 id="nw-h" className="eyebrow">
                Patrimonio neto
              </h2>
              <BigMoney cents={worth.net} className="mt-2 block text-[length:clamp(30px,14cqi,52px)]" decimals={false} />
              {first && series.length > 1 ? (
                <p className="mt-1 text-sm text-mute">
                  <Money cents={change} sign tone={change >= 0 ? 'pos' : 'neg'} className="font-semibold" /> desde {fmtMonth(first.date, loc, true).toLowerCase()}
                </p>
              ) : null}
              <div className="mt-5 grid grid-cols-2 gap-2">
                <Stat label="Tienes" sub={worth.owed ? <>Con <Money cents={worth.owed} decimals="never" /> que te deben</> : undefined}>
                  <Money cents={worth.assets} decimals="never" />
                </Stat>
                <Stat label="Debes">
                  <Money cents={worth.debts} decimals="never" />
                </Stat>
                <Stat label="Para el día a día">
                  <Money cents={worth.liquid} decimals="never" />
                </Stat>
                <Stat label="Ahorro e inversión">
                  <Money cents={worth.saved} decimals="never" />
                </Stat>
              </div>
            </section>
            {series.length > 1 ? (
              <ChartCard
                title="Cómo ha cambiado"
                sub="Patrimonio neto al cierre de cada periodo"
                table={{ head: ['Periodo', 'Patrimonio'], rows: series.map((p) => [fmtMonth(p.date, loc, true), (p.value / 100).toLocaleString(loc, { maximumFractionDigits: 0 })]) }}
              >
                <LineArea points={series} markToday={false} ariaLabel="Patrimonio neto por periodo" height={230} labelFor={(d) => fmtMonth(d, loc, true)} />
              </ChartCard>
            ) : (
              <section className="card flex items-center gap-4 text-sm text-mute">
                <Scale size={22} aria-hidden="true" />
                Verás aquí la evolución de tu patrimonio a partir del próximo periodo.
              </section>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="flex flex-col gap-4">
              {group('Para el día a día', daily, 'g-daily')}
              {group('Ahorro e inversión', saving, 'g-save')}
            </div>
            <div className="flex flex-col gap-4">
              {group('Tarjetas y préstamos', debts, 'g-debt')}
              {owedBy.length ? (
                <section className="card" aria-labelledby="g-owed">
                  <SectionHead id="g-owed" title="Te deben" action={<Money cents={worth.owed} className="font-semibold" />} />
                  <ul>
                    {owedBy.slice(0, 4).map((d) => (
                      <li key={d.person} className="py-1">
                        <button type="button" className="row-btn" onClick={() => go('medeben')}>
                          <Avatar name={d.person} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{d.person}</span>
                            <span className="block truncate text-[13px] text-mute">{d.overdue ? 'Ya pasó la fecha' : d.items.length === 1 ? (d.items[0].concept || 'Pendiente') : `${d.items.length} pendientes`}</span>
                          </span>
                          <Money cents={d.left} className="font-semibold" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="link mt-2 inline-flex items-center gap-1 text-sm" onClick={() => go('medeben')}>
                    {owedBy.length > 4 ? `Ver a las ${owedBy.length} personas` : 'Ver en Me deben'} <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </section>
              ) : null}
            </div>
          </div>
          {archived.length ? (
            <div>
              <button type="button" className="link text-sm" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
                {showArchived ? 'Ocultar archivadas' : `Ver archivadas (${archived.length})`}
              </button>
              {showArchived ? (
                <ul className="card mt-3 opacity-80">
                  {archived.map((a) => (
                    <AccountRow key={a.id} a={a} />
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="card">
          <Empty icon="Wallet" title="Agrega tu primera cuenta" body="Débito, efectivo, tarjeta de crédito, ahorro o inversión. Solo necesitas el saldo de hoy.">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'account' })}>
              <Plus size={16} aria-hidden="true" /> Nueva cuenta
            </button>
          </Empty>
        </div>
      )}
    </div>
  )
}
