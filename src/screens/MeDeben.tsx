import { useState } from 'react'
import { BellRing, CircleAlert, Clock, Plus } from 'lucide-react'
import type { Receivable } from '../data/types'
import { useData } from '../data/store'
import { openSheet, useDerived } from '../app/state'
import { Money } from '../ui/Money'
import { Avatar, Empty, Meter, PageHead, Stat } from '../ui/bits'
import { capitalize, fmtDay } from '../lib/dates'
import { isFee } from '../engine/clients'
import { debtors, dueOf, isOpen, leftOf, paidOf, type Debtor } from '../engine/owed'

/** "Venció hace 3 días", "Vence hoy", "Vence el 20 dic.". */
function DueBadge({ r }: { r: Receivable }) {
  const { ctx, today } = useDerived()
  const d = dueOf(r, today)
  if (d.state === 'none') return null
  if (d.state === 'overdue')
    return (
      <span className="badge badge-warn">
        <CircleAlert size={12} aria-hidden="true" /> Venció {d.days === 1 ? 'ayer' : `hace ${d.days} días`}
      </span>
    )
  if (d.state === 'today')
    return (
      <span className="badge badge-warn">
        <Clock size={12} aria-hidden="true" /> Vence hoy
      </span>
    )
  return <span className="badge">{d.days === 1 ? 'Vence mañana' : `Vence el ${fmtDay(r.due as string, ctx.s.locale)}`}</span>
}

function DebtorCard({ d }: { d: Debtor }) {
  const { ctx } = useDerived()
  const n = d.items.length
  return (
    <li className="card flex flex-col">
      <div className="flex items-start gap-3">
        <Avatar name={d.person} size={44} />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-[19px] leading-snug [overflow-wrap:anywhere]">{d.person}</h2>
          <p className="text-sm text-mute">
            {n === 1 ? '1 pendiente' : `${n} pendientes`}
            {/* With one debt its badge already says it is late. */}
            {n > 1 && d.overdue ? (
              <>
                {' · '}
                <Money cents={d.overdue} decimals="never" /> vencido
              </>
            ) : null}
          </p>
        </div>
        <Money cents={d.left} decimals="never" className="display text-[24px]" />
      </div>
      <ul className="mt-3 divide-y divide-divider">
        {d.items.map((r) => {
          const paid = paidOf(r)
          const left = leftOf(r)
          const what = r.kind === 'loan' ? 'Préstamo' : (ctx.cat.get(r.categoryId ?? '')?.name ?? 'Venta')
          const title = r.concept || what
          const meta = capitalize([title === what ? '' : what, `desde el ${fmtDay(r.date, ctx.s.locale)}`].filter(Boolean).join(' · '))
          return (
            <li key={r.id} className="py-3">
              <div className="flex items-start gap-3">
                <button type="button" className="min-w-0 flex-1 rounded-md text-left hover:underline" onClick={() => openSheet({ kind: 'owed', owed: r })}>
                  <span className="sr-only">Editar: </span>
                  <span className="block font-medium [overflow-wrap:anywhere]">{title}</span>
                  <span className="block text-[13px] text-mute">{meta}</span>
                </button>
                <Money cents={left} decimals="never" className="shrink-0 font-semibold" />
              </div>
              {paid ? (
                <div className="mt-2">
                  <Meter value={paid} max={r.amount} tone="pos" height={6} label={`${d.person} pagó ${Math.round((paid / r.amount) * 100)} por ciento`} />
                  <p className="mt-1 text-[12px] text-mute">
                    Pagó <Money cents={paid} decimals="never" /> de <Money cents={r.amount} decimals="never" />
                  </p>
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <DueBadge r={r} />
                <button type="button" className="btn btn-soft btn-sm ml-auto" onClick={() => openSheet({ kind: 'owedPay', owed: r })} aria-label={`Anotar pago de ${d.person}${r.concept ? ` por ${r.concept}` : ''}`}>
                  Anotar pago
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      <div className="mt-auto pt-3">
        <button type="button" className="btn btn-ghost btn-sm -ml-2" onClick={() => openSheet({ kind: 'owedNote', person: d.person, clientId: d.items.find((r) => r.clientId)?.clientId })}>
          <BellRing size={16} aria-hidden="true" /> Recordarle
        </button>
      </div>
    </li>
  )
}

function ClosedRow({ r }: { r: Receivable }) {
  const { ctx } = useDerived()
  return (
    <li>
      <button type="button" className="row-btn py-2.5" onClick={() => openSheet({ kind: 'owed', owed: r })}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">
            {r.person} · {r.concept || (r.kind === 'loan' ? 'Préstamo' : 'Pendiente')}
          </span>
          <span className="block text-[13px] text-mute">
            {r.forgiven ? (
              <>
                Saldada el {fmtDay(r.closedAt as string, ctx.s.locale)} · sin cobrar <Money cents={r.forgiven} decimals="never" />
              </>
            ) : (
              `Pagada el ${fmtDay(r.closedAt ?? r.payments[r.payments.length - 1]?.date ?? r.date, ctx.s.locale)}`
            )}
          </span>
        </span>
        <Money cents={r.amount} decimals="never" className="text-mute" />
      </button>
    </li>
  )
}

export function MeDeben() {
  const data = useData()
  const { ctx, today } = useDerived()
  const [showClosed, setShowClosed] = useState(false)
  const list = debtors(data.receivables, today)
  const total = list.reduce((s, d) => s + d.left, 0)
  const overdue = list.reduce((s, d) => s + d.overdue, 0)
  let collected = 0
  for (const r of data.receivables) for (const p of r.payments) if (p.date >= ctx.period.start && p.date <= ctx.period.end) collected += p.amount
  // The clients' months already paid are in Mensualidades.
  const fee = isFee(data.clients)
  const closed = data.receivables.filter((r) => !isOpen(r) && !fee(r))
  const add = () => openSheet({ kind: 'owed' })

  return (
    <div>
      <PageHead
        title="Me deben"
        sub={
          total ? (
            <>
              <Money cents={total} className="font-semibold text-ink" /> entre {list.length === 1 ? '1 persona' : `${list.length} personas`}
            </>
          ) : (
            'Lo que prestas y lo que vendes fiado, en un solo lugar.'
          )
        }
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={add}>
            <Plus size={16} aria-hidden="true" /> Nuevo cobro
          </button>
        }
      />
      {list.length ? (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-3 [&>:last-child]:col-span-2 md:[&>:last-child]:col-span-1">
            <Stat label="Te deben">
              <Money cents={total} decimals="never" />
            </Stat>
            <Stat label="Vencido" sub={overdue ? 'Ya pasó la fecha' : 'Nada vencido'}>
              <Money cents={overdue} decimals="never" className={overdue ? 'text-warn' : ''} />
            </Stat>
            <Stat label={ctx.s.startDay === 1 ? 'Te pagaron este mes' : 'Te pagaron este periodo'}>
              <Money cents={collected} decimals="never" />
            </Stat>
          </div>
          <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {list.map((d) => (
              <DebtorCard key={d.person} d={d} />
            ))}
          </ul>
        </>
      ) : (
        <div className="card">
          <Empty icon="HandCoins" title="Nadie te debe… por ahora" body="Anota lo que prestas, lo que vendes fiado o un trabajo que aún no te pagan. También puedes escribirlo en Agregar: «Juan me debe 3000».">
            <button type="button" className="btn btn-primary btn-sm" onClick={add}>
              <Plus size={16} aria-hidden="true" /> Nuevo cobro
            </button>
          </Empty>
        </div>
      )}
      {closed.length ? (
        <div className="mt-6">
          <button type="button" className="link text-sm" aria-expanded={showClosed} onClick={() => setShowClosed(!showClosed)}>
            {showClosed ? 'Ocultar las saldadas' : `Ver las saldadas (${closed.length})`}
          </button>
          {showClosed ? (
            <ul className="card mt-3">
              {closed.map((r) => (
                <ClosedRow key={r.id} r={r} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
