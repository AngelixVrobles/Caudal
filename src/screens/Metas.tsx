import { useState } from 'react'
import { CircleCheck, Plus, TriangleAlert } from 'lucide-react'
import type { Goal } from '../data/types'
import { useData } from '../data/store'
import { openSheet, useDerived } from '../app/state'
import { Money, useMoney } from '../ui/Money'
import { Empty, PageHead, Stat } from '../ui/bits'
import { Icon } from '../ui/Icon'
import { Ring } from '../charts/charts'
import { colorOf } from '../data/defaults'
import { addDays, addMonths, diffDays, fmtMonth, toISO, type ISODate } from '../lib/dates'
import { averages, goalMonthly, goalSaved, niceRound } from '../engine/finance'

function pace(g: Goal, today: ISODate): { rate: number; eta: ISODate | null; status: 'done' | 'ok' | 'behind' | 'idle' } {
  const saved = goalSaved(g)
  if (saved >= g.target) return { rate: 0, eta: null, status: 'done' }
  const since = addDays(today, -90)
  const recent = g.contributions.filter((c) => c.date >= since).reduce((s, c) => s + c.amount, 0)
  const rate = Math.max(0, recent / 3)
  const eta = rate > 0 ? addMonths(today, Math.ceil((g.target - saved) / rate)) : null
  if (g.targetDate) {
    const start = toISO(new Date(g.createdAt || Date.now()))
    const total = Math.max(1, diffDays(g.targetDate, start))
    const elapsed = Math.min(1, Math.max(0, diffDays(today, start) / total))
    const expected = g.target * elapsed
    return { rate, eta, status: saved + 1 >= expected * 0.9 ? 'ok' : 'behind' }
  }
  return { rate, eta, status: rate > 0 ? 'ok' : 'idle' }
}

function GoalCard({ g }: { g: Goal }) {
  const { ctx, today } = useDerived()
  const money = useMoney()
  const saved = goalSaved(g)
  const pct = g.target > 0 ? saved / g.target : 0
  const left = Math.max(0, g.target - saved)
  const monthly = goalMonthly(g, today)
  const pc = pace(g, today)
  const color = colorOf(g.color)
  const loc = ctx.s.locale
  const W = { decimals: 'never' } as const
  return (
    <li className="card flex flex-col">
      <div className="flex items-start gap-4">
        <Ring pct={pct} size={76} stroke={7} color={color}>
          <span style={{ color }}>
            <Icon name={g.icon} size={26} />
          </span>
        </Ring>
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-[18px] leading-snug [overflow-wrap:anywhere]">{g.name}</h3>
          <p className="mt-1 text-[15px]">
            <Money cents={saved} className="font-semibold" />{' '}
            <span className="whitespace-nowrap text-mute">
              de <Money cents={g.target} decimals="never" />
            </span>
          </p>
          <p className="mt-1.5">
            {pc.status === 'done' ? (
              <span className="badge badge-pos">
                <CircleCheck size={12} aria-hidden="true" /> Completada
              </span>
            ) : pc.status === 'behind' ? (
              <span className="badge badge-warn">
                <TriangleAlert size={12} aria-hidden="true" /> Atrasada
              </span>
            ) : pc.status === 'ok' ? (
              <span className="badge badge-pos">
                <CircleCheck size={12} aria-hidden="true" /> En camino
              </span>
            ) : (
              <span className="badge">Sin aportes recientes</span>
            )}
          </p>
        </div>
        <span className="display text-[22px]" aria-label={`${Math.round(pct * 100)} por ciento`}>
          {Math.min(100, Math.round(pct * 100))}%
        </span>
      </div>
      <p className="mt-4 text-sm text-mute">
        {pc.status === 'done'
          ? 'Lo lograste. Puedes archivarla o subir la meta.'
          : g.targetDate
            ? `Te faltan ${money(left, W)} · ${money(monthly, W)} al mes hasta ${fmtMonth(g.targetDate, loc, true).toLowerCase()}`
            : pc.eta
              ? `Te faltan ${money(left, W)} · a tu ritmo, la completas en ${fmtMonth(pc.eta, loc, true).toLowerCase()}`
              : `Te faltan ${money(left, W)}${monthly ? ` · plan de ${money(monthly, W)} al mes` : ''}`}
      </p>
      <div className="mt-auto flex gap-2 pt-4">
        <button type="button" className="btn btn-soft btn-sm flex-1" onClick={() => openSheet({ kind: 'contribute', goal: g })} aria-label={`${pc.status === 'done' ? 'Mover dinero' : 'Aportar'}: ${g.name}`}>
          {pc.status === 'done' ? 'Mover dinero' : 'Aportar'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openSheet({ kind: 'goal', goal: g })} aria-label={`Editar ${g.name}`}>
          Editar
        </button>
      </div>
    </li>
  )
}

export function Metas() {
  const data = useData()
  const { ctx, today, worth } = useDerived()
  const money = useMoney()
  const [showArchived, setShowArchived] = useState(false)
  const active = data.goals.filter((g) => !g.archived)
  const archived = data.goals.filter((g) => g.archived)
  const saved = active.reduce((s, g) => s + goalSaved(g), 0)
  const target = active.reduce((s, g) => s + g.target, 0)
  const monthly = active.reduce((s, g) => s + (goalSaved(g) < g.target ? goalMonthly(g, today) : 0), 0)
  const avg = averages(ctx, 3)
  const hasEmergency = active.some((g) => g.kind === 'emergency')
  const efTarget = avg.needs > 0 ? niceRound(avg.needs * 3) : 0

  return (
    <div>
      <PageHead
        title="Metas"
        sub={active.length ? <>Llevas <Money cents={saved} className="font-semibold text-ink" /> de <Money cents={target} /></> : 'Ahorra para lo que importa, con un plan claro.'}
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'goal' })}>
            <Plus size={16} aria-hidden="true" /> Nueva meta
          </button>
        }
      />
      {active.length ? (
        <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-3">
          <Stat label="Ahorrado en metas">
            <Money cents={saved} decimals="never" />
          </Stat>
          <Stat label="Plan mensual" sub="Lo que apartamos en «Disponible hoy»">
            <Money cents={monthly} decimals="never" />
          </Stat>
          <div className="col-span-2 md:col-span-1">
            <Stat label="Ahorro e inversión" sub="Saldo de esas cuentas, con o sin meta">
              <Money cents={worth.saved} decimals="never" />
            </Stat>
          </div>
        </div>
      ) : null}
      {!hasEmergency && efTarget ? (
        <div className="mb-4 flex flex-wrap items-center gap-4 rounded-[20px] bg-surface p-4">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-brand text-white">
            <Icon name="Umbrella" size={21} />
          </span>
          <p className="min-w-[200px] flex-1 text-sm">
            <span className="font-semibold">Empieza por un fondo de emergencia.</span> <span className="text-mute">Tres meses de tus gastos básicos serían {money(efTarget)}.</span>
          </p>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'goal' })}>
            Crear fondo
          </button>
        </div>
      ) : null}
      {active.length ? (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {active.map((g) => (
            <GoalCard key={g.id} g={g} />
          ))}
        </ul>
      ) : (
        <div className="card">
          <Empty icon="Target" title="Tu primera meta" body="Un viaje, el inicial de un apartamento, tu fondo de emergencia. Ponle cifra y fecha y te decimos cuánto apartar cada mes.">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'goal' })}>
              <Plus size={16} aria-hidden="true" /> Crear meta
            </button>
          </Empty>
        </div>
      )}
      {archived.length ? (
        <div className="mt-6">
          <button type="button" className="link text-sm" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? 'Ocultar archivadas' : `Ver archivadas (${archived.length})`}
          </button>
          {showArchived ? (
            <ul className="mt-3 grid grid-cols-1 gap-4 opacity-80 md:grid-cols-2 xl:grid-cols-3">
              {archived.map((g) => (
                <GoalCard key={g.id} g={g} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
