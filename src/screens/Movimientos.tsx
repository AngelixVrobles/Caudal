import { useId, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, FileUp, Plus, Search, Sparkles, X } from 'lucide-react'
import type { Tx } from '../data/types'
import { store, useData } from '../data/store'
import { openSheet, useDerived, useUI, type TxFilter } from '../app/state'
import { Money } from '../ui/Money'
import { Empty, PageHead, Stat } from '../ui/bits'
import { TxRow } from '../ui/TxRow'
import { toast } from '../ui/toast'
import { useAI, categorize, aiError } from '../features/ai'
import { saveFile, savedMessage, txsCsv } from '../features/files'
import { useDictationAvailable } from '../features/voice'
import { fmtDay, fmtPeriod, fmtRelDay, periodFor, shiftPeriod, type ISODate, type Period } from '../lib/dates'
import { norm } from '../lib/text'
import { parseAmount } from '../lib/money'
import { txBase } from '../engine/finance'

type TypeF = 'all' | 'expense' | 'income' | 'transfer'
const PAGE = 150

function startRange(f: TxFilter, today: ISODate, startDay: number): Period | null {
  if (f.from && f.to) return { key: 'custom', start: f.from, end: f.to }
  if (f.uncategorized || f.q) return null
  return periodFor(today, startDay)
}

/** What can be picked in a filter: what is in use, then what is archived. */
function Options({ items: [live, old] }: { items: { id: string; name: string }[][] }) {
  const list = (xs: { id: string; name: string }[]) =>
    xs.map((x) => (
      <option key={x.id} value={x.id}>
        {x.name}
      </option>
    ))
  return (
    <>
      {list(live)}
      {old.length ? <optgroup label="Archivadas">{list(old)}</optgroup> : null}
    </>
  )
}

export function Movimientos() {
  const data = useData()
  const { ctx, today } = useDerived()
  const { filter } = useUI()
  const ai = useAI()
  const canDictate = useDictationAvailable()
  const ways = ['uno por uno', ...(canDictate ? ['dictando'] : []), ...(ai.state !== 'off' ? ['con foto de la factura'] : []), 'importando el CSV de tu banco']
  const fid = useId()
  const s = ctx.s
  const [q, setQ] = useState(filter.q ?? '')
  const [type, setType] = useState<TypeF>(filter.type ?? 'all')
  const [categoryId, setCategoryId] = useState(filter.categoryId ?? '')
  const [accountId, setAccountId] = useState(filter.accountId ?? '')
  const [uncat, setUncat] = useState(!!filter.uncategorized)
  const [range, setRange] = useState<Period | null>(() => startRange(filter, today, s.startDay))
  const [limit, setLimit] = useState(PAGE)
  const [busy, setBusy] = useState(false)

  const nq = norm(q.trim())
  // «250», «$250» or «RD$ 1,250» also looks for that exact amount.
  const qAmount = /^(?:[a-z]{2,3})?\s*[$€£]?\s*\d[\d.,]*$/i.test(q.trim()) ? parseAmount(q) : null
  const list: Tx[] = []
  for (const t of data.txs) {
    if (range && (t.date < range.start || t.date > range.end)) continue
    if (type !== 'all' && t.type !== type) continue
    if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) continue
    if (categoryId && t.categoryId !== categoryId && !t.splits?.some((x) => x.categoryId === categoryId)) continue
    if (uncat && (t.type === 'transfer' || t.type === 'adjust' || t.categoryId || t.splits?.length)) continue
    if (nq) {
      const names = [t.categoryId, ...(t.splits ?? []).map((x) => x.categoryId)].map((id) => ctx.cat.get(id ?? '')?.name ?? '')
      const accs = [t.accountId, t.toAccountId].map((id) => ctx.acc.get(id ?? '')?.name ?? '')
      const hay = norm([t.payee, t.note ?? '', ...(t.tags ?? []).map((x) => `#${x}`), ...names, ...accs].join(' '))
      if (!hay.includes(nq) && !(qAmount !== null && Math.abs(t.amount) === qAmount)) continue
    }
    list.push(t)
  }
  let income = 0
  let expense = 0
  for (const t of list) {
    if (t.type === 'income') income += txBase(ctx, t)
    else if (t.type === 'expense') expense += txBase(ctx, t)
  }
  const uncatHere = list.filter((t) => (t.type === 'expense' || t.type === 'income') && !t.categoryId && !t.splits?.length)

  // Group the visible page by day.
  const groups: { date: ISODate; items: Tx[]; net: number }[] = []
  for (const t of list.slice(0, limit)) {
    let g = groups[groups.length - 1]
    if (!g || g.date !== t.date) {
      g = { date: t.date, items: [], net: 0 }
      groups.push(g)
    }
    g.items.push(t)
    if (t.type === 'income') g.net += txBase(ctx, t)
    else if (t.type === 'expense') g.net -= txBase(ctx, t)
  }

  const active = !!(q || type !== 'all' || categoryId || accountId || uncat)
  const clear = () => {
    setQ('')
    setType('all')
    setCategoryId('')
    setAccountId('')
    setUncat(false)
    setLimit(PAGE)
  }
  const shift = (n: number) => {
    const base = range && range.key !== 'custom' ? range : periodFor(range?.start ?? today, s.startDay)
    setRange(shiftPeriod(base, n, s.startDay))
    setLimit(PAGE)
  }

  const runAI = async () => {
    setBusy(true)
    try {
      const batch = uncatHere.slice(0, 80)
      const m = await categorize(batch, data, new AbortController().signal)
      const upd = batch.filter((t) => m.has(t.id)).map((t) => ({ ...t, categoryId: m.get(t.id) }))
      if (upd.length) {
        store.bulk({ txs: upd })
        toast(`Categorizamos ${upd.length} movimientos`, { action: { label: 'Deshacer', run: () => store.bulk({ txs: batch.filter((t) => m.has(t.id)) }) } })
      } else toast('No encontramos una categoría clara para estos', { tone: 'info' })
    } catch (e) {
      const msg = aiError(e)
      if (msg) toast(msg, { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const exportCsv = async () => {
    const name = range ? `caudal-movimientos-${range.start}-a-${range.end}.csv` : `caudal-movimientos-${today}.csv`
    const r = await saveFile(name, txsCsv(list, ctx))
    const m = savedMessage(r, 'CSV')
    if (m) toast(m.text, { tone: m.tone })
  }

  // Archived ones keep their movements, so they can still be picked, after the rest.
  const accs = [data.accounts.filter((a) => !a.archived), data.accounts.filter((a) => a.archived)]
  const cats = [data.categories.filter((c) => !c.archived), data.categories.filter((c) => c.archived)]

  return (
    <div>
      <PageHead
        title="Movimientos"
        sub={`${list.length} ${list.length === 1 ? 'movimiento' : 'movimientos'}${range ? ` · ${range.key === 'custom' ? `${fmtDay(range.start, s.locale)} – ${fmtDay(range.end, s.locale)}` : fmtPeriod(range, s.locale, s.startDay)}` : ' · todo el historial'}`}
        actions={
          <>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'csv' })}>
              <FileUp size={16} aria-hidden="true" /> Importar
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={exportCsv} disabled={!list.length}>
              <Download size={16} aria-hidden="true" /> Exportar
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'capture' })}>
              <Plus size={16} aria-hidden="true" /> Agregar
            </button>
          </>
        }
      />

      <div className="card-tight mb-4 flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label htmlFor={`${fid}-q`} className="sr-only">
            Buscar movimientos
          </label>
          <div className="input flex flex-1 items-center gap-2">
            <Search size={18} className="shrink-0 text-faint" aria-hidden="true" />
            <input id={`${fid}-q`} type="search" className="min-w-0 flex-1 appearance-none text-ellipsis bg-transparent outline-none" placeholder="Ej. colmado, #viaje o 250…" value={q} onChange={(e) => (setQ(e.target.value), setLimit(PAGE))} />
          </div>
          <div className="flex items-center gap-1 self-start sm:self-auto" role="group" aria-label="Periodo">
            <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="Periodo anterior">
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <span className="min-w-[128px] text-center text-sm font-semibold" aria-live="polite">
              {range ? (range.key === 'custom' ? `${fmtDay(range.start, s.locale)} – ${fmtDay(range.end, s.locale)}` : fmtPeriod(range, s.locale, s.startDay)) : 'Todo'}
            </span>
            <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="Periodo siguiente" disabled={!!range && range.end >= today}>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            <button type="button" className="chip" aria-pressed={!range} onClick={() => (setRange(range ? null : periodFor(today, s.startDay)), setLimit(PAGE))}>
              Todo
            </button>
          </div>
        </div>
        <div className="scroll-x -mx-4 px-4">
          <div className="flex items-center gap-2">
            {(
              [
                ['all', 'Todos'],
                ['expense', 'Gastos'],
                ['income', 'Ingresos'],
                ['transfer', 'Transferencias'],
              ] as [TypeF, string][]
            ).map(([v, l]) => (
              <button key={v} type="button" className="chip shrink-0" aria-pressed={type === v} onClick={() => setType(v)}>
                {l}
              </button>
            ))}
            <span className="mx-1 h-6 w-px shrink-0 bg-line" aria-hidden="true" />
            <select className="chip shrink-0" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Filtrar por categoría">
              <option value="">Todas las categorías</option>
              <Options items={cats} />
            </select>
            <select className="chip shrink-0" value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Filtrar por cuenta">
              <option value="">Todas las cuentas</option>
              <Options items={accs} />
            </select>
            <button type="button" className="chip shrink-0" aria-pressed={uncat} onClick={() => setUncat(!uncat)}>
              Sin categoría
            </button>
            {active ? (
              <button type="button" className="chip shrink-0 text-link" onClick={clear}>
                <X size={14} aria-hidden="true" /> Limpiar
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="card-tight mb-4 grid grid-cols-3 gap-3 sm:gap-6">
        <Stat bare label="Ingresos">
          <Money cents={income} className="text-pos" decimals="never" />
        </Stat>
        <Stat bare label="Gastos">
          <Money cents={expense} decimals="never" />
        </Stat>
        <Stat bare label="Neto">
          <Money cents={income - expense} sign className={income - expense < 0 ? 'text-neg' : ''} decimals="never" />
        </Stat>
      </div>

      {uncatHere.length && ai.state !== 'off' ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[20px] bg-surface p-4">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-brand text-white">
            <Sparkles size={19} aria-hidden="true" />
          </span>
          <p className="min-w-[180px] flex-1 text-sm">
            <span className="font-semibold">{uncatHere.length} sin categoría.</span> <span className="text-mute">La IA puede sugerirlas en segundos; luego puedes corregir cualquiera.</span>
          </p>
          <button type="button" className="btn btn-brand btn-sm" onClick={runAI} disabled={busy}>
            {busy ? 'Categorizando…' : 'Categorizar con IA'}
          </button>
        </div>
      ) : null}

      {groups.length ? (
        <div className="card px-3 py-2 sm:px-4 sm:py-3">
          {groups.map((g) => (
            <section key={g.date} aria-label={fmtRelDay(g.date, s.locale, today)} className={groups.length > 20 ? 'cv-auto' : undefined} style={groups.length > 20 ? { containIntrinsicSize: `auto ${36 + g.items.length * 64}px` } : undefined}>
              <div className="sticky top-[calc(var(--topbar,0px))] z-[1] flex items-center justify-between bg-surface px-1 pb-1 pt-3">
                <h3 className="text-[13px] font-semibold uppercase tracking-wide text-mute">
                  {fmtRelDay(g.date, s.locale, today)}
                  {['Hoy', 'Ayer'].includes(fmtRelDay(g.date, s.locale, today)) ? <span className="font-normal normal-case"> · {fmtDay(g.date, s.locale)}</span> : null}
                </h3>
                <Money cents={g.net} sign className="text-[13px] text-mute" />
              </div>
              <ul className="px-3">
                {g.items.map((t) => (
                  <TxRow key={t.id} t={t} ctx={ctx} onOpen={(tx) => openSheet({ kind: 'tx', tx })} />
                ))}
              </ul>
            </section>
          ))}
          {list.length > limit ? (
            <div className="flex justify-center py-3">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setLimit(limit + PAGE)}>
                Mostrar más ({list.length - limit})
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="card">
          {data.txs.length ? (
            <Empty icon="Search" title="Nada por aquí" body={active ? 'Ningún movimiento coincide con estos filtros.' : 'No hay movimientos en este periodo.'}>
              {active ? (
                <button type="button" className="btn btn-soft btn-sm" onClick={clear}>
                  Limpiar filtros
                </button>
              ) : (
                <button type="button" className="btn btn-soft btn-sm" onClick={() => setRange(null)}>
                  Ver todo el historial
                </button>
              )}
            </Empty>
          ) : (
            <Empty icon="Receipt" title="Aún no hay movimientos" body={`Agrégalos ${ways.slice(0, -1).join(', ')} o ${ways[ways.length - 1]}.`}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openSheet({ kind: 'capture' })}>
                <Plus size={16} aria-hidden="true" /> Agregar
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'csv' })}>
                Importar CSV
              </button>
            </Empty>
          )}
        </div>
      )}
    </div>
  )
}
