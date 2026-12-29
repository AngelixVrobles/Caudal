import { useId, useState } from 'react'
import { FileSpreadsheet, TriangleAlert, Upload } from 'lucide-react'
import type { AppData, Tx } from '../data/types'
import { store, useData } from '../data/store'
import { useDerived } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { Field, Segmented, Toggle } from '../ui/Field'
import { AccountSelect } from '../ui/pickers'
import { toast } from '../ui/toast'
import { useMoney } from '../ui/Money'
import { parseCSV } from '../lib/csv'
import { parseAmount } from '../lib/money'
import { daysInMonth, fmtDay, toISO, type ISODate } from '../lib/dates'
import { norm, prettyPayee, uid } from '../lib/text'
import { guessCategory } from '../engine/parse'
import { isDup } from '../engine/dupes'
import { aiError, categorize, useAI } from './ai'
import type { Ends } from './forms'

type DateFmt = 'dmy' | 'mdy' | 'ymd'
interface ColMap {
  date: number
  desc: number
  amount: number
  debit: number
  credit: number
  category: number
}

const HEADS: Record<keyof ColMap, string[]> = {
  date: ['fecha', 'date', 'fecha operacion', 'fecha de operacion', 'fecha movimiento', 'dia'],
  desc: ['descripcion', 'concepto', 'detalle', 'description', 'comercio', 'movimiento', 'payee', 'memo', 'name', 'referencia', 'establecimiento'],
  amount: ['monto', 'importe', 'amount', 'cantidad', 'valor', 'total'],
  debit: ['cargo', 'cargos', 'retiro', 'retiros', 'debito', 'debit', 'egreso', 'egresos', 'salida', 'withdrawal'],
  credit: ['abono', 'abonos', 'deposito', 'depositos', 'credito', 'credit', 'ingreso', 'ingresos', 'entrada', 'deposit'],
  category: ['categoria', 'category', 'rubro'],
}

const MONTHS: Record<string, number> = {
  ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12,
}

function mk(y: number, m: number, d: number): ISODate | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m - 1)) return null
  return toISO(new Date(y, m - 1, d, 12))
}

function parseDate(v: string | undefined, fmt: DateFmt): ISODate | null {
  const s = (v ?? '').trim().toLowerCase()
  if (!s) return null
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s)
  if (m) return mk(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s)
  if (m) {
    let y = +m[3]
    if (y < 100) y += 2000
    return fmt === 'mdy' ? mk(y, +m[1], +m[2]) : mk(y, +m[2], +m[1])
  }
  m = /^(\d{1,2})[\s\-/.]+([a-záéíóú]{3,})\.?[\s\-/.]+(\d{2,4})/.exec(s)
  if (m) {
    const mo = MONTHS[norm(m[2]).slice(0, 3)]
    let y = +m[3]
    if (y < 100) y += 2000
    return mo ? mk(y, mo, +m[1]) : null
  }
  return null
}

function amountCell(v: string | undefined): number | null {
  const s = (v ?? '').trim()
  if (!s) return null
  const neg = /^\(.*\)$/.test(s) || /-\s*$/.test(s)
  const a = parseAmount(s)
  if (a === null) return null
  return neg ? -Math.abs(a) : a
}

function guessMap(rows: string[][], header: boolean): ColMap {
  const map: ColMap = { date: -1, desc: -1, amount: -1, debit: -1, credit: -1, category: -1 }
  const width = Math.max(0, ...rows.slice(0, 20).map((r) => r.length))
  if (header && rows[0]) {
    const h = rows[0].map((c) => norm(c))
    for (const k of Object.keys(HEADS) as (keyof ColMap)[]) {
      const i = h.findIndex((x) => HEADS[k].some((w) => x === w || x.startsWith(`${w} `) || x.endsWith(` ${w}`)))
      if (i >= 0 && !Object.values(map).includes(i)) map[k] = i
    }
  }
  const body = rows.slice(header ? 1 : 0, 40)
  const share = (i: number, f: (v: string) => boolean) => body.filter((r) => f(r[i] ?? '')).length / Math.max(1, body.length)
  if (map.date < 0) for (let i = 0; i < width; i++) if (share(i, (v) => !!parseDate(v, 'dmy')) > 0.6) ((map.date = i), (i = width))
  if (map.amount < 0 && map.debit < 0) {
    for (let i = width - 1; i >= 0; i--) if (i !== map.date && share(i, (v) => amountCell(v) !== null && !parseDate(v, 'dmy')) > 0.6) ((map.amount = i), (i = -1))
  }
  if (map.desc < 0) {
    let best = -1
    let bestLen = 0
    for (let i = 0; i < width; i++) {
      if (Object.values(map).includes(i)) continue
      const len = body.reduce((s, r) => s + ((r[i] ?? '').match(/[a-z]/gi)?.length ?? 0), 0)
      if (len > bestLen) ((best = i), (bestLen = len))
    }
    map.desc = best
  }
  return map
}

function guessFmt(rows: string[][], col: number, locale: string): DateFmt {
  for (const r of rows.slice(0, 200)) {
    const v = (r[col] ?? '').trim()
    if (/^\d{4}[-/.]/.test(v)) return 'ymd'
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]/.exec(v)
    if (m) {
      if (+m[1] > 12) return 'dmy'
      if (+m[2] > 12) return 'mdy'
    }
  }
  return locale === 'en-US' ? 'mdy' : 'dmy'
}

interface Cand {
  ok: boolean
  date: ISODate | null
  payee: string
  amount: number
  type: 'expense' | 'income'
  categoryId?: string
  dup: boolean
}

function build(data: AppData, rows: string[][], header: boolean, map: ColMap, mode: 'single' | 'split', sign: 'neg' | 'pos', fmt: DateFmt): Cand[] {
  const out: Cand[] = []
  const cats = new Map(data.categories.map((c) => [norm(c.name), c]))
  for (const r of rows.slice(header ? 1 : 0, 5000)) {
    if (!r.some((c) => c.trim())) continue
    const date = parseDate(r[map.date], fmt)
    const desc = (r[map.desc] ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
    let amount = 0
    let type: 'expense' | 'income' = 'expense'
    if (mode === 'single') {
      const a = amountCell(r[map.amount])
      if (a === null || a === 0) continue
      const isExpense = sign === 'neg' ? a < 0 : a > 0
      type = isExpense ? 'expense' : 'income'
      amount = Math.abs(a)
    } else {
      const d = amountCell(r[map.debit])
      const c = amountCell(r[map.credit])
      if (d) {
        type = 'expense'
        amount = Math.abs(d)
      } else if (c) {
        type = 'income'
        amount = Math.abs(c)
      } else continue
    }
    const payee = prettyPayee(desc) || (type === 'income' ? 'Ingreso' : 'Gasto')
    const named = map.category >= 0 ? cats.get(norm(r[map.category] ?? '')) : undefined
    const categoryId = named && named.kind === type ? named.id : guessCategory(data, payee, type).id
    const ok = !!date
    out.push({ ok, date, payee, amount, type, categoryId, dup: ok ? isDup(data, { date: date as ISODate, amount, payee, type }) : false })
  }
  return out
}

export function CsvImportSheet({ onClose, onDone }: Ends) {
  const data = useData()
  const { ctx } = useDerived()
  const ai = useAI()
  const money = useMoney()
  const fid = useId()
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<string[][]>([])
  const [header, setHeader] = useState(true)
  const [map, setMap] = useState<ColMap>({ date: -1, desc: -1, amount: -1, debit: -1, credit: -1, category: -1 })
  const [mode, setMode] = useState<'single' | 'split'>('single')
  const [sign, setSign] = useState<'neg' | 'pos'>('neg')
  const [fmt, setFmt] = useState<DateFmt>('dmy')
  const [accountId, setAccountId] = useState<string | undefined>(data.accounts.find((a) => !a.archived)?.id)
  const [includeDups, setIncludeDups] = useState(false)
  const [aiCat, setAiCat] = useState(true)
  const [error, setError] = useState('')

  const load = (text: string, name: string) => {
    const r = parseCSV(text.replace(/^﻿/, '')).filter((x) => x.length > 1 || (x[0] ?? '').trim())
    if (r.length < 2) {
      setError('No encontramos filas en ese archivo. Revisa que sea un CSV exportado de tu banco.')
      return
    }
    const hasHeader = r[0].some((c) => /[a-z]/i.test(c)) && !r[0].some((c) => parseDate(c, 'dmy'))
    const m = guessMap(r, hasHeader)
    setError('')
    setFileName(name)
    setRows(r)
    setHeader(hasHeader)
    setMap(m)
    setMode(m.amount < 0 && (m.debit >= 0 || m.credit >= 0) ? 'split' : 'single')
    if (m.date >= 0) setFmt(guessFmt(r.slice(hasHeader ? 1 : 0), m.date, ctx.s.locale))
    // A single amount column that never goes negative means expenses come as positive numbers.
    if (m.amount >= 0) {
      const vals = r.slice(hasHeader ? 1 : 0, 200).map((x) => amountCell(x[m.amount]) ?? 0)
      setSign(vals.some((v) => v < 0) ? 'neg' : 'pos')
    }
  }

  const onFile = (f: File | undefined) => {
    if (!f) return
    if (f.size > 5_000_000) {
      setError('El archivo es muy grande (máximo 5 MB).')
      return
    }
    f.text().then(
      (t) => load(t, f.name),
      () => setError('No se pudo leer el archivo.'),
    )
  }

  const width = Math.max(0, ...rows.slice(0, 20).map((r) => r.length))
  const colName = (i: number) => (header ? rows[0]?.[i]?.trim() || `Columna ${i + 1}` : `Columna ${i + 1}`)
  const ready = rows.length > 0 && map.date >= 0 && map.desc >= 0 && (mode === 'single' ? map.amount >= 0 : map.debit >= 0 || map.credit >= 0)
  const cands = ready ? build(data, rows, header, map, mode, sign, fmt) : []
  const valid = cands.filter((c) => c.ok)
  const dups = valid.filter((c) => c.dup).length
  const toImport = valid.filter((c) => includeDups || !c.dup)
  const bad = cands.length - valid.length
  const acc = accountId ? ctx.acc.get(accountId) : undefined

  const doImport = () => {
    if (!accountId || !toImport.length) return
    const now = Date.now()
    const txs: Tx[] = toImport.map((c, i) => {
      const t: Tx = { id: uid(), date: c.date as ISODate, amount: c.amount, type: c.type, accountId, payee: c.payee, source: 'csv', createdAt: now + i }
      if (c.categoryId) t.categoryId = c.categoryId
      return t
    })
    store.bulk({ txs })
    toast(`${txs.length} movimientos importados`, { action: { label: 'Deshacer', run: () => store.bulk({ removeTxs: txs }) }, ms: 8000 })
    const unc = txs.filter((t) => !t.categoryId)
    if (aiCat && ai.state !== 'off' && unc.length) {
      void (async () => {
        let done = 0
        try {
          for (let i = 0; i < Math.min(unc.length, 400); i += 80) {
            const chunk = unc.slice(i, i + 80)
            const m = await categorize(chunk, data, new AbortController().signal)
            const upd = chunk.filter((t) => m.has(t.id)).map((t) => ({ ...t, categoryId: m.get(t.id) }))
            if (upd.length) store.bulk({ txs: upd })
            done += upd.length
          }
          if (done) toast(`La IA categorizó ${done} movimientos`)
        } catch (e) {
          const msg = aiError(e)
          if (msg) toast(msg, { tone: 'error' })
        }
      })()
    }
    onDone()
  }

  const colSelect = (k: keyof ColMap, label: string, optional = false) => (
    <Field label={label} htmlFor={`${fid}-${k}`}>
      <select id={`${fid}-${k}`} className="input" value={map[k]} onChange={(e) => setMap({ ...map, [k]: Number(e.target.value) })}>
        <option value={-1}>{optional ? 'Ninguna' : 'Elige una columna'}</option>
        {Array.from({ length: width }, (_, i) => (
          <option key={i} value={i}>
            {colName(i)}
          </option>
        ))}
      </select>
    </Field>
  )

  return (
    <Sheet
      open
      onClose={onClose}
      guard
      title="Importar CSV"
      subtitle="Exporta tus movimientos desde la banca en línea y súbelos aquí."
      wide
      footer={
        <div className="flex items-center gap-3">
          <span className="text-sm text-mute" aria-live="polite">
            {ready ? `${toImport.length} por importar${acc ? ` a ${acc.name}` : ''}` : ''}
          </span>
          <button type="button" className="btn btn-primary ml-auto" disabled={!ready || !accountId || !toImport.length} onClick={doImport}>
            Importar {toImport.length || ''}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <label className="flex cursor-pointer items-center gap-4 rounded-[20px] border border-dashed border-line p-4 transition-colors hover:bg-raised">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-raised">{fileName ? <FileSpreadsheet size={22} aria-hidden="true" /> : <Upload size={22} aria-hidden="true" />}</span>
          <span className="min-w-0">
            <span className="block truncate font-semibold">{fileName || 'Elegir archivo CSV'}</span>
            <span className="text-[13px] text-mute">{fileName ? `${rows.length - (header ? 1 : 0)} filas · toca para cambiarlo` : 'CSV o TXT separado por comas, punto y coma o tabuladores'}</span>
          </span>
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
        </label>
        {error ? (
          <p className="flex items-start gap-2 text-sm text-neg" role="alert">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {error}
          </p>
        ) : null}

        {rows.length ? (
          <>
            <Toggle checked={header} onChange={(v) => (setHeader(v), setMap(guessMap(rows, v)))} label="La primera fila son títulos" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {colSelect('date', 'Fecha')}
              {colSelect('desc', 'Descripción')}
            </div>
            <Segmented<'single' | 'split'>
              label="Columnas de monto"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'single', label: 'Una columna de monto' },
                { value: 'split', label: 'Cargo y abono separados' },
              ]}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {mode === 'single' ? (
                <>
                  {colSelect('amount', 'Monto')}
                  <Field label="Los gastos aparecen" htmlFor={`${fid}-sign`}>
                    <select id={`${fid}-sign`} className="input" value={sign} onChange={(e) => setSign(e.target.value as 'neg' | 'pos')}>
                      <option value="neg">En negativo (−250)</option>
                      <option value="pos">En positivo (250)</option>
                    </select>
                  </Field>
                </>
              ) : (
                <>
                  {colSelect('debit', 'Cargos (gastos)', true)}
                  {colSelect('credit', 'Abonos (ingresos)', true)}
                </>
              )}
              <Field label="Formato de fecha" htmlFor={`${fid}-fmt`}>
                <select id={`${fid}-fmt`} className="input" value={fmt} onChange={(e) => setFmt(e.target.value as DateFmt)}>
                  <option value="dmy">Día/Mes/Año</option>
                  <option value="mdy">Mes/Día/Año</option>
                  <option value="ymd">Año-Mes-Día</option>
                </select>
              </Field>
              {colSelect('category', 'Categoría (opcional)', true)}
            </div>
            <Field label="Importar a la cuenta" htmlFor={`${fid}-acc`}>
              <AccountSelect id={`${fid}-acc`} value={accountId} onChange={setAccountId} accounts={data.accounts} noneLabel="Elige una cuenta" />
            </Field>

            {ready ? (
              <div>
                <div className="mb-2 flex flex-wrap gap-2">
                  <span className="badge badge-brand">{valid.length} movimientos</span>
                  {dups ? <span className="badge badge-warn">{dups} posibles duplicados</span> : null}
                  {bad ? <span className="badge badge-neg">{bad} sin fecha válida (se omiten)</span> : null}
                </div>
                <div className="scroll-x rounded-[12px] bg-raised">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <caption className="sr-only">Vista previa de la importación</caption>
                    <thead>
                      <tr className="text-mute">
                        <th className="px-3 py-2 font-semibold">Fecha</th>
                        <th className="px-3 py-2 font-semibold">Descripción</th>
                        <th className="px-3 py-2 font-semibold">Categoría</th>
                        <th className="px-3 py-2 text-right font-semibold">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cands.slice(0, 8).map((c, i) => (
                        <tr key={i} className={`border-t border-divider ${!c.ok || (c.dup && !includeDups) ? 'opacity-50' : ''}`}>
                          <td className="whitespace-nowrap px-3 py-2">{c.date ? fmtDay(c.date, ctx.s.locale, true) : 'Inválida'}</td>
                          <td className="max-w-[220px] truncate px-3 py-2">
                            {c.payee}
                            {c.dup ? <span className="ml-1.5 text-[12px] text-warn">duplicado</span> : null}
                          </td>
                          <td className="px-3 py-2 text-mute">{ctx.cat.get(c.categoryId ?? '')?.name ?? 'Sin categoría'}</td>
                          <td className={`num whitespace-nowrap px-3 py-2 text-right ${c.type === 'income' ? 'text-pos' : ''}`}>{money(c.type === 'income' ? c.amount : -c.amount, { currency: acc?.currency, sign: c.type === 'income' })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="text-sm text-warn">Elige las columnas de fecha, descripción y monto para ver la vista previa.</p>
            )}
            {dups ? <Toggle checked={includeDups} onChange={setIncludeDups} label="Importar también los duplicados" description="Déjalo apagado si ya habías capturado algunos de estos movimientos." /> : null}
            {ai.state !== 'off' && valid.some((c) => !c.categoryId) ? <Toggle checked={aiCat} onChange={setAiCat} label="Categorizar con IA los que falten" description={`${valid.filter((c) => !c.categoryId).length} movimientos no tienen categoría.`} /> : null}
          </>
        ) : null}
      </div>
    </Sheet>
  )
}
