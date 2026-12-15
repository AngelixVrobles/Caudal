import { useSyncExternalStore } from 'react'
import { use, errCode, type SampleFn } from '../app/platform'
import type { AppData, Settings, Tx } from '../data/types'
import { isISODate, addDays, type ISODate } from '../lib/dates'
import { prettyPayee, uid } from '../lib/text'
import { guessCategory } from '../engine/parse'
import { store, useSettings } from '../data/store'
import { WEB } from '../app/target'

// --- availability --------------------------------------------------------------------

type AiState = 'unknown' | 'ready' | 'off'
// The web app runs outside Claude: no AI, known from the start.
let state: AiState = WEB ? 'off' : 'unknown'
let sampleFn: SampleFn | null = null
let images = false
let tools = false
const subs = new Set<() => void>()
const setState = (s: AiState) => {
  state = s
  for (const f of subs) f()
}

export async function initAI() {
  const s = await use<SampleFn>('sample')
  sampleFn = s
  if (!s) return setState('off')
  try {
    const l = await s.limits()
    images = !!l.images
    tools = !!l.tools
  } catch {
    images = false
  }
  setState('ready')
}

/** What AI can do here. `byUser` means the person switched it off in Ajustes; the view itself may still allow it. */
export function useAI(): { state: AiState; images: boolean; tools: boolean; byUser: boolean } {
  const st = useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => state,
  )
  const byUser = useSettings().ai === false
  return { state: byUser ? 'off' : st, images, tools, byUser }
}

/** Whether this view can sample at all, whatever the person's setting. */
export const aiAvailable = () => state !== 'off'

/** Non-hook read of what this view's sampling allows. */
export const aiCaps = () => ({ images, tools })

export function getSample(): SampleFn | null {
  return state === 'off' || store.data.settings?.ai === false ? null : sampleFn
}

const PERMANENT = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']

/** Viewer-facing words for a failed call; also turns the feature off when the failure is permanent. */
export function aiError(e: unknown): string {
  const code = errCode(e)
  if (PERMANENT.includes(code)) {
    setState('off')
    return 'La IA no está disponible en esta vista. Todo lo demás sigue funcionando.'
  }
  switch (code) {
    case 'cancelled':
      return ''
    case 'rate_limited':
      return 'Hiciste muchas solicitudes seguidas. Espera un momento y vuelve a intentar.'
    case 'session_expired':
      return 'Tu sesión expiró. Vuelve a iniciar sesión en Claude.'
    case 'image_rejected':
      return 'No pudimos leer esa imagen. Prueba con una foto JPG o PNG más nítida.'
    case 'images_unavailable':
      return 'Esta vista no puede enviar fotos a la IA.'
    case 'tools_unavailable':
      return 'Esta vista no permite que la IA consulte tus datos.'
    case 'refused':
      return 'La IA no pudo procesar esto. Intenta decirlo de otra forma.'
    case 'invalid_json':
      return 'La respuesta no llegó en el formato esperado. Intenta de nuevo.'
    case 'prompt_too_large':
      return 'Es demasiado texto. Pega una parte a la vez.'
    case 'empty_completion':
      return 'No hubo respuesta. Intenta con algo más concreto.'
    default:
      return 'No se pudo completar. Revisa tu conexión e intenta de nuevo.'
  }
}

// --- shared helpers -------------------------------------------------------------------------

export interface Draft {
  id: string
  date: ISODate
  amount: number
  type: 'expense' | 'income'
  payee: string
  categoryId?: string
  accountId?: string
  items?: { name: string; amount: number }[]
  currency?: string
}

const catList = (data: AppData, kind?: 'expense' | 'income') =>
  data.categories
    .filter((c) => !c.archived && (!kind || c.kind === kind))
    .map((c) => `${c.id}=${c.name}`)
    .join(', ')

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) : NaN
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function cleanDate(v: unknown, today: ISODate): ISODate {
  return isISODate(v) && v <= addDays(today, 1) && v >= addDays(today, -800) ? v : today
}

function validCat(data: AppData, id: unknown, type: 'expense' | 'income', payee: string): string | undefined {
  if (typeof id === 'string' && data.categories.some((c) => c.id === id && c.kind === type && !c.archived)) return id
  return guessCategory(data, payee, type).id
}

// --- receipt photo ------------------------------------------------------------------------------

export async function readReceipt(file: Blob, data: AppData, s: Settings, today: ISODate, signal: AbortSignal): Promise<Draft> {
  const sample = getSample()
  if (!sample) throw { code: 'not_granted' }
  const prompt = `Eres un lector de facturas, recibos y comprobantes de pago. Mira la imagen y extrae la compra.
Hoy es ${today}. Moneda habitual: ${s.baseCurrency}.
Categorías disponibles (usa el id exacto): ${catList(data, 'expense')}.
Responde solo JSON con esta forma:
{"comercio": string, "fecha": "YYYY-MM-DD" o null, "total": number o null, "moneda": "código ISO 4217" o null, "categoria": id o null, "articulos": [{"nombre": string, "importe": number}]}
Reglas: total es lo pagado en total (con impuestos y propina si aparecen), número con punto decimal. Máximo 12 artículos. Si la imagen no es un comprobante, responde {"comercio": "", "total": null}.`
  const r = await sample.json<Record<string, unknown>>(prompt, { images: file, signal, modelTier: 'default' })
  const total = num(r?.total)
  const payee = prettyPayee(str(r?.comercio))
  const items = Array.isArray(r?.articulos)
    ? (r.articulos as unknown[])
        .slice(0, 12)
        .map((it) => {
          const o = (it ?? {}) as Record<string, unknown>
          const a = num(o.importe)
          return { name: str(o.nombre, 60), amount: a === null ? 0 : Math.round(a * 100) }
        })
        .filter((x) => x.name)
    : []
  return {
    id: uid(),
    date: cleanDate(r?.fecha, today),
    amount: total && total > 0 ? Math.round(total * 100) : 0,
    type: 'expense',
    payee,
    categoryId: validCat(data, r?.categoria, 'expense', payee),
    items,
    currency: typeof r?.moneda === 'string' && /^[A-Z]{3}$/.test(r.moneda) ? r.moneda : undefined,
  }
}

// --- pasted bank text ----------------------------------------------------------------------------

export async function readBankText(text: string, data: AppData, s: Settings, today: ISODate, signal: AbortSignal): Promise<Draft[]> {
  const sample = getSample()
  if (!sample) throw { code: 'not_granted' }
  const accounts = data.accounts
    .filter((a) => !a.archived)
    .map((a) => `${a.id}=${a.name}`)
    .join(', ')
  const prompt = `Convierte este texto de mi banco (notificaciones, SMS, correos o un estado de cuenta copiado) en movimientos.
Hoy es ${today}. Moneda: ${s.baseCurrency}. Si falta el año, usa el más reciente que no sea futuro.
Categorías de gasto: ${catList(data, 'expense')}.
Categorías de ingreso: ${catList(data, 'income')}.
Cuentas: ${accounts || 'ninguna'}.
Responde solo JSON: {"movimientos":[{"fecha":"YYYY-MM-DD","monto":number,"tipo":"gasto" o "ingreso","comercio":string,"categoria":id o null,"cuenta":id o null}]}
Reglas: monto siempre positivo y el tipo indica la dirección. Ignora saldos, límites, promociones y lo que no sea un movimiento. Máximo 60 movimientos. Limpia el nombre del comercio (sin números de referencia).
Texto:
"""
${text.slice(0, 14_000)}
"""`
  const r = await sample.json<Record<string, unknown>>(prompt, { signal, modelTier: 'default' })
  const list = Array.isArray(r?.movimientos) ? (r.movimientos as unknown[]) : []
  const out: Draft[] = []
  for (const it of list.slice(0, 60)) {
    const o = (it ?? {}) as Record<string, unknown>
    const amount = num(o.monto)
    if (!amount || amount <= 0) continue
    const type = o.tipo === 'ingreso' ? 'income' : 'expense'
    const payee = prettyPayee(str(o.comercio)) || (type === 'income' ? 'Ingreso' : 'Gasto')
    const acc = typeof o.cuenta === 'string' && data.accounts.some((a) => a.id === o.cuenta) ? o.cuenta : undefined
    out.push({ id: uid(), date: cleanDate(o.fecha, today), amount: Math.round(amount * 100), type, payee, categoryId: validCat(data, o.categoria, type, payee), accountId: acc })
  }
  return out
}

// --- bulk categorization -----------------------------------------------------------------------

export async function categorize(txs: Tx[], data: AppData, signal: AbortSignal): Promise<Map<string, string>> {
  const sample = getSample()
  if (!sample) throw { code: 'not_granted' }
  const rows = txs.slice(0, 80).map((t) => ({ id: t.id, comercio: t.payee, tipo: t.type === 'income' ? 'ingreso' : 'gasto', nota: t.note ?? '' }))
  const prompt = `Asigna una categoría a cada movimiento.
Categorías de gasto: ${catList(data, 'expense')}.
Categorías de ingreso: ${catList(data, 'income')}.
Responde solo JSON: {"asignaciones":[{"id": string, "categoria": id}]}. Usa solo ids de la lista; si no estás seguro usa "otros" para gastos y "otros_ingresos" para ingresos.
Movimientos: ${JSON.stringify(rows)}`
  const r = await sample.json<Record<string, unknown>>(prompt, { signal, modelTier: 'quick' })
  const out = new Map<string, string>()
  const valid = new Set(data.categories.map((c) => c.id))
  if (Array.isArray(r?.asignaciones))
    for (const a of r.asignaciones as unknown[]) {
      const o = (a ?? {}) as Record<string, unknown>
      if (typeof o.id === 'string' && typeof o.categoria === 'string' && valid.has(o.categoria)) out.set(o.id, o.categoria)
    }
  return out
}
