import { useLayoutEffect, useRef, useState } from 'react'
import { BellRing, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Clock, Minus, Plus } from 'lucide-react'
import type { Receivable } from '../data/types'
import { useData } from '../data/store'
import { openSheet, useDerived } from '../app/state'
import { BigMoney, Money, useMoney } from '../ui/Money'
import { Avatar, Empty, Meter, PageHead, Stat } from '../ui/bits'
import { Segmented } from '../ui/Field'
import { currencySymbol } from '../lib/money'
import { addMonths, diffDays, fmtDay, fmtMonth, fmtOn, monthKey, type ISODate } from '../lib/dates'
import { coversTo, feeCandidates, feeMonth, feeState, feeWords, feeYear, monthWord, paidUntil, perMonth, type ClientRow, type FeeState } from '../engine/clients'
import { isOpen, paidOf } from '../engine/owed'
import { countWord, FeeBadge, FeeMoney, PaidButton, perWord, useFeeSaid } from '../features/ClientBits'

type Group = 'late' | 'due' | 'paid' | 'none'

const HEAD: Record<Group, string> = { late: 'Atrasados', due: 'Por cobrar', paid: 'Ya pagaron', none: 'Sin cobro este mes' }

const newClient = () => openSheet({ kind: 'client' })

/** A client this month: what they owe or paid, and the two things you do about it. */
function Row({ row, now }: { row: ClientRow; now: boolean }) {
  const data = useData()
  const { ctx, today } = useDerived()
  const loc = ctx.s.locale
  const { c, fee, state, next } = row
  // This month everything they owe counts; in another one, only its own charge.
  const owed = now ? row.owed : []
  const several = owed.length > 1
  const first = owed[0]
  const target = first ?? (fee && isOpen(fee) ? fee : undefined)
  // A month still to come is paid from here only when it is the next one: the ones before it go first.
  const payable = target && (state !== 'soon' || first || (!row.owed.length && !(next && next.date < target.date)))
  const near = target && diffDays(target.date, today) <= 5
  const until = state === 'paid' && now ? paidUntil(c, data.receivables, today) : undefined
  const badge = several ? (
    <FeeBadge r={first} text={`Debe ${countWord(c.freq, owed.length)}`} />
  ) : first && first.id !== fee?.id ? (
    <FeeBadge r={first} text={`Debe ${feeWords([first])}`} />
  ) : fee ? (
    <FeeBadge r={fee} text={until ? `Pagado hasta ${coversTo(c.freq, until.date, today)}` : undefined} />
  ) : (
    <span className="badge">{!c.active ? 'En pausa' : next ? `Próximo cobro: ${fmtDay(next.date, loc)}` : 'Sin cobros'}</span>
  )
  const shown = first ?? fee
  return (
    <li className="relative -mx-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md px-3 py-2.5 transition-colors hover:bg-raised @[620px]:grid-cols-[minmax(0,1fr)_204px_108px]">
      {/* The whole row opens the client; the two buttons sit on top. */}
      <button type="button" className="col-span-2 flex w-full items-center gap-3 rounded-md text-left after:absolute after:inset-0 after:rounded-md @[620px]:col-span-1" onClick={() => openSheet({ kind: 'clientView', clientId: c.id })}>
        <Avatar name={c.name} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium [overflow-wrap:anywhere]">{c.name}</span>
          <span className="block text-[13px] text-mute [overflow-wrap:anywhere]">{c.concept ? `${c.concept} · el ${c.day}` : `El ${c.day}`}</span>
        </span>
        <span className="text-right">
          {several ? <Money cents={row.left} className="block font-semibold" /> : shown ? <FeeMoney r={shown} className="block font-semibold" /> : <Money cents={c.amount} currency={c.currency} className="block font-semibold text-mute" />}
          {several ? (
            <span className="block text-[13px] text-mute">
              <Money cents={c.amount} currency={c.currency} /> {perWord(c.freq)}
            </span>
          ) : shown && isOpen(shown) && paidOf(shown) ? (
            <span className="block text-[13px] text-mute">
              faltan <FeeMoney r={shown} left />
            </span>
          ) : null}
        </span>
      </button>
      <div className="pl-[52px] @[620px]:pl-0 @[620px]:text-right">{badge}</div>
      <div className="relative flex min-h-[36px] items-center justify-end gap-1 empty:pointer-events-none">
        {target && near ? (
          <button type="button" className="icon-btn h-10 w-10" onClick={() => openSheet({ kind: 'owedNote', person: c.name, clientId: c.id })} aria-label={`Recordarle a ${c.name}`} title="Recordarle">
            <BellRing size={18} aria-hidden="true" />
          </button>
        ) : null}
        {payable ? <PaidButton c={c} r={target} more={several} /> : null}
      </div>
    </li>
  )
}

const groupOf = (r: ClientRow, now: boolean, today: ISODate): Group => {
  if (now && r.owed.some((x) => feeState(x, today) === 'late')) return 'late'
  if (!r.state || r.state === 'skipped') return 'none'
  return r.state === 'late' ? 'late' : r.state === 'paid' ? 'paid' : 'due'
}

function MonthView({ month, now }: { month: ISODate; now: boolean }) {
  const data = useData()
  const { ctx, today } = useDerived()
  const s = ctx.s
  const [showPaused, setShowPaused] = useState(false)
  const m = feeMonth(data, s, month, today)
  const paused = m.rows.filter((r) => !r.c.active && !r.owed.length && !r.fee)
  const rows = m.rows.filter((r) => !paused.includes(r))
  const groups = (['late', 'due', 'paid', 'none'] as const).map((g) => ({ g, rows: rows.filter((r) => groupOf(r, now, today) === g) })).filter((x) => x.rows.length)
  const per = perMonth(data.clients, s)
  const active = data.clients.filter((c) => c.active).length
  const word = monthWord(month)
  const next = m.rows.reduce<Receivable | undefined>((a, r) => (r.next && !(a && a.date <= r.next.date) ? r.next : a), undefined)
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-5">
      <section className="card lg:order-2" aria-labelledby="men-sum">
        <h2 id="men-sum" className="eyebrow">
          Cobrado de {word}
        </h2>
        {m.count ? (
          <>
            <div className="@container mt-2">
              <BigMoney fit cents={m.collected} decimals={false} className="[--max:44px]" />
            </div>
            <p className="mt-1 mb-4 text-[15px] text-mute">
              de <Money cents={m.expected} decimals="never" /> ·{' '}
              <span className="font-semibold text-ink">{m.paid === m.count ? (m.count === 1 ? 'ya te pagó' : 'todos pagaron') : `${m.paid} de ${m.count} pagaron`}</span>
            </p>
            <Meter value={m.collected} max={m.expected} tone="pos" height={10} label={`Cobrado ${m.expected ? Math.round((m.collected / m.expected) * 100) : 0} por ciento de ${word}`} />
          </>
        ) : (
          <p className="mt-2 text-[15px]">{now ? 'Este mes no hay cobros.' : `En ${word} no hay cobros.`}{now && next ? ` El próximo es ${fmtOn(next.date, s.locale, today)}, de ${next.person}.` : ''}</p>
        )}
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-divider pt-4">
          <Stat bare label="Atrasado" sub={m.lateClients ? (m.lateClients === 1 ? '1 cliente' : `${m.lateClients} clientes`) : 'Nadie'}>
            <Money cents={m.late} decimals="never" className={m.late ? 'text-warn' : ''} />
          </Stat>
          <Stat bare label="Te pagan al mes" sub={active === 1 ? '1 cliente' : `${active} clientes`}>
            <Money cents={per} decimals="never" />
          </Stat>
        </div>
        <p className="mt-4 text-[13px] text-mute">Cada pago entra en tus ingresos y en «Disponible hoy» cuando lo anotas, no antes.</p>
      </section>
      <div className="min-w-0">
        <div className="card @container">
          {groups.length ? (
            groups.map(({ g, rows: list }) => (
              <section key={g} aria-labelledby={`men-${g}`} className="[&+&]:mt-4 [&+&]:border-t [&+&]:border-divider [&+&]:pt-4">
                <h2 id={`men-${g}`} className="eyebrow mb-1">
                  {g === 'none' && !now ? `Sin cobro en ${word}` : HEAD[g]} <span className="font-medium text-faint">· {list.length}</span>
                </h2>
                <ul>
                  {list.map((r) => (
                    <Row key={r.c.id} row={r} now={now} />
                  ))}
                </ul>
              </section>
            ))
          ) : (
            <p className="text-sm text-mute">Todos tus clientes están en pausa.</p>
          )}
        </div>
        {paused.length ? (
          <div className="mt-5">
            <button type="button" className="link text-sm" aria-expanded={showPaused} onClick={() => setShowPaused(!showPaused)}>
              {showPaused ? 'Ocultar los que están en pausa' : `Ver en pausa (${paused.length})`}
            </button>
            {showPaused ? (
              <ul className="card @container mt-3">
                {paused.map((r) => (
                  <Row key={r.c.id} row={r} now={now} />
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

const CELL: Record<FeeState, { Icon: typeof Clock; cls: string; label: string }> = {
  paid: { Icon: CircleCheck, cls: 'text-pos', label: 'Pagó' },
  late: { Icon: CircleAlert, cls: 'text-warn', label: 'Atrasado' },
  today: { Icon: Clock, cls: 'text-warn', label: 'Para hoy' },
  due: { Icon: Clock, cls: 'text-mute', label: 'Por cobrar' },
  soon: { Icon: Clock, cls: 'text-faint', label: 'Por cobrar' },
  skipped: { Icon: Minus, cls: 'text-mute', label: 'No se cobra' },
}
/** Stays put while the months slide under it, the edge of the card included. */
const STUCK = 'sticky left-0 z-10 bg-surface pr-3 text-left shadow-[-24px_0_0_var(--c-surface)]'

/** The sheet of paper everyone keeps: clients down, months across. */
function YearView({ year }: { year: number }) {
  const data = useData()
  const { ctx, today } = useDerived()
  const money = useMoney()
  const say = useFeeSaid()
  const box = useRef<HTMLDivElement>(null)
  const loc = ctx.s.locale
  const y = feeYear(data, ctx.s, year, today)
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}-01`)
  const cur = monthKey(today)
  const states = new Set(y.rows.flatMap((r) => r.cells.flatMap((x) => (x ? [feeState(x, today)] : []))))
  if (states.has('due')) states.delete('soon')
  // On a phone the months do not fit: start at this one.
  useLayoutEffect(() => {
    const el = box.current
    const at = el?.querySelector<HTMLElement>('[data-now]')
    if (el && at) el.scrollLeft = at.offsetLeft + at.offsetWidth * 1.5 - el.clientWidth
  }, [year])
  if (!y.rows.length)
    return (
      <div className="card">
        <p className="text-sm text-mute">En {year} no hay cobros de tus clientes.</p>
      </div>
    )
  return (
    <div className="card">
      <div ref={box} className="scroll-x relative -mx-5 px-5 sm:-mx-6 sm:px-6">
        <table className="w-full min-w-[690px] table-fixed border-separate border-spacing-0 text-sm">
          <caption className="sr-only">Cobros de {year}, por cliente y mes</caption>
          <colgroup>
            <col className="w-[132px] sm:w-[200px]" />
          </colgroup>
          <thead>
            <tr className="text-mute">
              <th scope="col" className={`${STUCK} py-2 font-semibold`}>
                Cliente
              </th>
              {months.map((m) => (
                <th key={m} scope="col" data-now={monthKey(m) === cur ? '' : undefined} className={`py-2 text-center font-semibold ${monthKey(m) === cur ? 'text-ink' : ''}`}>
                  <span aria-hidden="true">{fmtMonth(m, loc, true).split(' ')[0]}</span>
                  <span className="sr-only">{monthWord(m)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {y.rows.map(({ c, cells }) => (
              <tr key={c.id}>
                <th scope="row" className={`${STUCK} border-t border-divider py-1 font-medium`}>
                  <button type="button" className="block w-full truncate rounded-md py-2 text-left hover:underline" onClick={() => openSheet({ kind: 'clientView', clientId: c.id })}>
                    {c.name}
                  </button>
                </th>
                {cells.map((r, i) => {
                  const st = r && CELL[feeState(r, today)]
                  return (
                    <td key={months[i]} className="border-t border-divider p-0 text-center">
                      {r && st ? (
                        <button type="button" className="icon-btn" title={say(r)} aria-label={`${c.name}, ${monthWord(r.date)}: ${say(r)}`} onClick={() => openSheet({ kind: 'owed', owed: r })}>
                          <st.Icon size={20} className={st.cls} aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="sr-only">Sin cobro</span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="text-mute">
              <th scope="row" className={`${STUCK} border-t border-line py-3 font-semibold`}>
                Cobrado <span className="font-medium text-faint">{currencySymbol(ctx.s.baseCurrency, loc)}</span>
              </th>
              {y.collected.map((v, i) => (
                <td key={months[i]} className="num money-sensitive border-t border-line py-3 text-center text-[12px] whitespace-nowrap">
                  {v ? money(v, { compact: true, bare: true }) : '–'}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-mute">
        {(Object.keys(CELL) as FeeState[])
          .filter((k) => states.has(k))
          .map((k) => {
            const { Icon, cls, label } = CELL[k]
            return (
              <li key={k} className="inline-flex items-center gap-1.5">
                <Icon size={16} className={cls} aria-hidden="true" /> {label}
              </li>
            )
          })}
      </ul>
    </div>
  )
}

export function Mensualidades() {
  const data = useData()
  const { ctx, today } = useDerived()
  const [view, setView] = useState<'month' | 'year'>('month')
  const [offset, setOffset] = useState(0)
  const [years, setYears] = useState(0)
  const month = addMonths(`${monthKey(today)}-01`, offset)
  const year = Number(today.slice(0, 4)) + years
  const byMonth = view === 'month'
  const n = byMonth ? offset : years
  const move = byMonth ? setOffset : setYears
  const bring = feeCandidates(data).length

  if (!data.clients.length)
    return (
      <div>
        <PageHead title="Mensualidades" sub="Los clientes que te pagan cada mes: quién pagó y quién falta." />
        <div className="card">
          <Empty
            icon="CalendarCheck"
            title="Que ningún cliente se te pase"
            body="Agrega a cada cliente con su monto y su día de cobro. El cobro de cada mes aparece solo, lo que no te paguen queda en «Me deben» y les mandas el recordatorio por WhatsApp."
          >
            <button type="button" className="btn btn-primary btn-sm" onClick={newClient}>
              <Plus size={16} aria-hidden="true" /> Nuevo cliente
            </button>
            {bring ? (
              <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'feesImport' })}>
                Traer de Recurrentes ({bring})
              </button>
            ) : null}
          </Empty>
        </div>
      </div>
    )

  return (
    <div>
      <PageHead
        title="Mensualidades"
        sub={
          <span className="inline-flex items-center gap-1">
            <button type="button" className="icon-btn -ml-3 h-9 w-9" onClick={() => move(n - 1)} aria-label={byMonth ? 'Mes anterior' : 'Año anterior'}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <span className="min-w-[120px] text-center font-semibold text-ink" aria-live="polite">
              {byMonth ? fmtMonth(month, ctx.s.locale) : year}
            </span>
            <button type="button" className="icon-btn h-9 w-9" onClick={() => move(n + 1)} aria-label={byMonth ? 'Mes siguiente' : 'Año siguiente'} disabled={n >= (byMonth ? 12 : 1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
            {n ? (
              <button type="button" className="link ml-1 text-sm" onClick={() => move(0)}>
                Hoy
              </button>
            ) : null}
          </span>
        }
        actions={
          <>
            <Segmented<'month' | 'year'>
              label="Ver"
              value={view}
              onChange={setView}
              options={[
                { value: 'month', label: 'El mes' },
                { value: 'year', label: 'El año' },
              ]}
            />
            <button type="button" className="btn btn-primary btn-sm min-h-[44px]" onClick={newClient}>
              <Plus size={16} aria-hidden="true" /> Nuevo cliente
            </button>
          </>
        }
      />
      {byMonth ? <MonthView month={month} now={!offset} /> : <YearView year={year} />}
      {bring ? (
        <p className="mt-6">
          <button type="button" className="link text-sm" onClick={() => openSheet({ kind: 'feesImport' })}>
            Traer clientes de Recurrentes
          </button>
        </p>
      ) : null}
    </div>
  )
}
