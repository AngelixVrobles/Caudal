import { useSyncExternalStore } from 'react'
import type { ChatTurn, SampleTool } from '../app/platform'
import type { AppData, Tx } from '../data/types'
import { store } from '../data/store'
import { HOME, REGIONS } from '../data/defaults'
import { derivedFor } from '../app/state'
import { addDays, isISODate, periodFor, todayISO, type ISODate } from '../lib/dates'
import { fmtMoney } from '../lib/money'
import { norm, prettyPayee, uid } from '../lib/text'
import { instalments, type CardStatus } from '../engine/cards'
import { summarize, txBase, goalSaved, goalMonthly, recurringCurrency } from '../engine/finance'
import { simulate, type PayMode, type SimResult } from '../engine/plan'
import { defaultAccount, guessCategory } from '../engine/parse'
import { feeMonth, feesPaid, feeWords, isFee, perMonth, type FeeState } from '../engine/clients'
import { debtors, isOpen, leftOf } from '../engine/owed'
import { aiCaps, aiError, getSample } from './ai'

// --- conversation state (memory only: closes with the tab) ---------------------------------

export interface TxCard {
  kind: 'tx'
  id: string
  tx: Tx
  status: 'pending' | 'saved' | 'dismissed'
}
export interface BudgetCard {
  kind: 'budget'
  id: string
  items: { categoryId: string; amount: number }[]
  status: 'pending' | 'saved' | 'dismissed'
}
export interface SimCard {
  kind: 'sim'
  id: string
  price: number
  mode: PayMode
  months: number
  result: SimResult
}
export type Card = TxCard | BudgetCard | SimCard

export interface Msg {
  id: string
  role: 'user' | 'assistant'
  text: string
  cards: Card[]
  error?: string
  pending?: boolean
  stopped?: boolean
  tools?: string[]
}

let msgs: Msg[] = []
const subs = new Set<() => void>()
const set = (next: Msg[]) => {
  msgs = next
  for (const f of subs) f()
}
const patch = (id: string, p: Partial<Msg> | ((m: Msg) => Partial<Msg>)) => set(msgs.map((m) => (m.id === id ? { ...m, ...(typeof p === 'function' ? p(m) : p) } : m)))

export function useChat(): Msg[] {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => msgs,
  )
}
export function updateCard(msgId: string, cardId: string, p: Partial<TxCard> | Partial<BudgetCard>) {
  patch(msgId, (m) => ({ cards: m.cards.map((c) => (c.id === cardId ? ({ ...c, ...p } as Card) : c)) }))
}
let current: AbortController | null = null
export function stopChat() {
  current?.abort()
}
/** Empties the conversation and hands back what was there, for Deshacer. */
export function clearChat(): Msg[] {
  current?.abort()
  const old = msgs
  set([])
  return old
}
export function restoreChat(old: Msg[]) {
  if (!msgs.length) set(old.map((m) => (m.pending ? { ...m, pending: false, stopped: true } : m)))
}
/** Sends the question behind a failed answer again. */
export function retry(botId: string) {
  if (current) return
  const i = msgs.findIndex((m) => m.id === botId)
  const q = i > 0 ? msgs[i - 1] : undefined
  if (!q || q.role !== 'user') return
  set(msgs.slice(0, i - 1).concat(msgs.slice(i + 1)))
  void send(q.text)
}
export const isBusy = () => !!current

// --- helpers ------------------------------------------------------------------------------------

const units = (cents: number) => Math.round(cents) / 100
const cents = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) : NaN
  return Number.isFinite(n) ? Math.round(n * 100) : null
}
const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function findCat(data: AppData, v: unknown, kind?: 'expense' | 'income') {
  const s = norm(str(v))
  if (!s) return undefined
  return data.categories.find((c) => (!kind || c.kind === kind) && !c.archived && (c.id === s || norm(c.name) === s)) ?? data.categories.find((c) => (!kind || c.kind === kind) && !c.archived && norm(c.name).includes(s))
}
function findAcc(data: AppData, v: unknown) {
  const s = norm(str(v))
  if (!s) return undefined
  return data.accounts.find((a) => !a.archived && (a.id === s || norm(a.name) === s)) ?? data.accounts.find((a) => !a.archived && norm(a.name).includes(s))
}

function context(): { text: string } {
  const data = store.data
  const s = data.settings
  if (!s) return { text: '' }
  const today = todayISO()
  const d = derivedFor(data, s, today)
  const m = (c: number) => fmtMoney(c, s.baseCurrency, s.locale)
  const country = REGIONS.find((r) => r.locale === s.locale)?.label
  const top = [...d.cur.byCat.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id, v]) => `${d.ctx.cat.get(id)?.name ?? id} ${m(v)}`)
    .join('; ')
  const biz = data.businesses
    .filter((b) => !b.archived)
    .map((b) => {
      const t = d.cur.biz.get(b.id)
      return `${b.name}: entró ${m(t?.income ?? 0)}, gastó ${m(t?.expense ?? 0)}, ganancia ${m((t?.income ?? 0) - (t?.expense ?? 0))}`
    })
    .join('; ')
  const fee = isFee(data.clients)
  const fees = feeMonth(data, s, today, today)
  const owed = debtors(data.receivables.filter((r) => !fee(r)), today)
    .slice(0, 8)
    .map((x) => `${x.person} ${m(x.left)}${x.overdue ? ` (vencido: ${m(x.overdue)})` : x.next ? ` (quedó en pagar el ${x.next})` : ''}`)
    .join('; ')
  const bills = d.soon
    .filter((u) => !u.income)
    .slice(0, 8)
    .map((u) => `${u.card ? 'pago de tarjeta ' : ''}${u.name} ${m(u.base)} el ${u.date}`)
    .join('; ')
  const lines = [
    `Hoy es ${today}.${country ? ` País: ${country}.` : ''} Moneda principal: ${s.baseCurrency}. Formato regional: ${s.locale}.${s.name ? ` La persona se llama ${s.name}.` : ''}`,
    `Periodo actual: ${d.ctx.period.start} a ${d.ctx.period.end}. Método de presupuesto: ${s.method}.`,
    d.sts.leftPeriod < 0
      ? `Disponible para gastar hoy: ${m(d.sts.today)}. Ya se pasó por ${m(-d.sts.leftPeriod)} de lo que tenía para gastar en el periodo (quedan ${d.sts.daysLeft} días).`
      : `Disponible para gastar hoy: ${m(d.sts.today)} (≈ ${m(d.sts.perDay)} por día, ${d.sts.daysLeft} días restantes, ${m(d.sts.leftPeriod)} libres en el periodo).`,
    `Dinero en cuentas de uso diario: ${m(d.worth.liquid)}. Ahorro e inversión: ${m(d.worth.saved)}. Reservas de efectivo (débito, efectivo y ahorro): ${m(d.worth.reserves)}. Deudas: ${m(d.worth.debts)}. Patrimonio neto: ${m(d.worth.net)}.`,
    `Este periodo: ingresos ${m(d.cur.income)}, gastos ${m(d.cur.expense)}. Principales gastos: ${top || 'ninguno'}.`,
    ...(biz ? [`Negocios este periodo (sus gastos salen de lo que venden, no del presupuesto personal): ${biz}.`] : []),
    ...(owed ? [`Te deben (préstamos y ventas fiadas; cuenta en el patrimonio; lo que devuelven de un préstamo no es ingreso): ${owed}. Con lo que deben los clientes de mensualidades, el total por cobrar es ${m(d.worth.owed)}.`] : []),
    ...(data.clients.length ? [`Cobra mensualidades a ${data.clients.filter((c) => c.active).length} clientes (${m(perMonth(data.clients, s))} al mes). De este mes pagaron ${fees.paid} de ${fees.count}: entraron ${m(fees.collected)} de ${m(fees.expected)}. Atrasado: ${m(fees.late)}. Consulta mensualidades_clientes antes de hablar de ellos.`] : []),
    `Próximos pagos (14 días): ${bills || 'ninguno'}.`,
    ...(d.cards.length ? [`Tiene ${d.cards.length === 1 ? '1 tarjeta' : `${d.cards.length} tarjetas`} de crédito: consulta tarjetas_credito antes de hablar de ellas.`] : []),
    `Salud financiera: ${d.health.score}/100.`,
    `Categorías (id=nombre): ${data.categories
      .filter((c) => !c.archived)
      .map((c) => {
        const b = c.businessId ? d.ctx.biz.get(c.businessId) : undefined
        return `${c.id}=${c.name}${b ? ` (negocio ${b.name})` : ''}`
      })
      .join(', ')}.`,
    `Cuentas (id=nombre): ${data.accounts
      .filter((a) => !a.archived)
      .map((a) => `${a.id}=${a.name}${a.type === 'credit' ? ' (tarjeta de crédito)' : ''}${a.currency !== s.baseCurrency ? ` (en ${a.currency})` : ''}`)
      .join(', ') || 'ninguna'}.`,
  ]
  return { text: lines.join('\n') }
}

const PREAMBLE = `Eres el asistente de Caudal, una app de finanzas personales. Hablas español neutro, cálido y directo, como un amigo que sabe de dinero.
Reglas:
- Usa las herramientas para consultar datos antes de dar cifras. Nunca inventes montos, fechas ni movimientos.
- Para registrar un movimiento usa proponer_movimiento; para límites de presupuesto, proponer_presupuesto. La persona confirma en la app; no digas que ya quedó guardado.
- Para preguntas tipo "¿me alcanza?" usa simular_compra.
- Si alguien pagó una mensualidad o algo que debía, no uses proponer_movimiento (quedaría como un ingreso aparte y seguiría debiendo): di que toque «Pagó» en Mensualidades o «Anotar pago» en Me deben, o que escriba en Agregar «María me pagó».
- Pagar una tarjeta es una transferencia de una cuenta a la tarjeta, nunca un gasto: las compras ya se contaron al hacerlas.
- Respuestas breves: 2 a 6 líneas. Puedes usar listas con "- " y **negritas**. No uses tablas ni encabezados.
- Si te piden algo fuera de finanzas personales, redirige con amabilidad.
- No des asesoría de inversión específica (qué acción comprar); sí principios generales.
Contexto actual:`

// --- tools ----------------------------------------------------------------------------------------

const FEE_STATUS: Record<FeeState, string> = { late: 'atrasado', today: 'se cobra hoy', due: 'cobrado, con días para pagar', soon: 'todavía no se cobra', paid: 'pagado', skipped: 'no se le cobra' }

const CARD_STATUS: Record<CardStatus, string> = {
  setup: 'faltan sus fechas de corte y de pago',
  clear: 'el último corte cerró en cero',
  paid: 'el último corte está pagado',
  open: 'por pagar, con tiempo',
  soon: 'vence en pocos días',
  today: 'vence hoy',
  late: 'venció y no hay un pago anotado que cubra el mínimo',
  financed: 'el mínimo está cubierto y el resto genera intereses',
}

function makeTools(botId: string): SampleTool[] {
  const addCard = (c: Card) => patch(botId, (m) => ({ cards: [...m.cards, c] }))
  const noteTool = (name: string) => patch(botId, (m) => ({ tools: [...(m.tools ?? []), name] }))
  const ctxNow = () => {
    const data = store.data
    const s = data.settings!
    return { data, s, d: derivedFor(data, s, todayISO()) }
  }
  return [
    {
      name: 'buscar_movimientos',
      description: 'Busca movimientos por texto (comercio, nota), categoría, tipo y rango de fechas. Devuelve hasta 40 y el total.',
      inputSchema: {
        type: 'object',
        properties: {
          texto: { type: 'string', description: 'Palabra a buscar en el comercio o la nota' },
          categoria: { type: 'string', description: 'id o nombre de categoría' },
          tipo: { type: 'string', enum: ['gasto', 'ingreso', 'transferencia'] },
          desde: { type: 'string', description: 'YYYY-MM-DD' },
          hasta: { type: 'string', description: 'YYYY-MM-DD' },
          limite: { type: 'number' },
        },
      },
      execute: (i) => {
        noteTool('Buscó movimientos')
        const { data, d } = ctxNow()
        const q = norm(str(i.texto))
        const cat = findCat(data, i.categoria)
        const type = i.tipo === 'ingreso' ? 'income' : i.tipo === 'transferencia' ? 'transfer' : i.tipo === 'gasto' ? 'expense' : null
        const from = isISODate(i.desde) ? i.desde : '0000-01-01'
        const to = isISODate(i.hasta) ? i.hasta : '9999-12-31'
        const lim = Math.max(1, Math.min(40, Number(i.limite) || 25))
        let total = 0
        let count = 0
        const out: unknown[] = []
        for (const t of data.txs) {
          if (t.date < from || t.date > to) continue
          if (type && t.type !== type) continue
          if (cat && t.categoryId !== cat.id && !t.splits?.some((x) => x.categoryId === cat.id)) continue
          if (q && !norm(`${t.payee} ${t.note ?? ''}`).includes(q)) continue
          count++
          total += txBase(d.ctx, t)
          if (out.length < lim)
            out.push({ fecha: t.date, concepto: t.payee, monto: units(t.amount), moneda: d.ctx.acc.get(t.accountId)?.currency ?? d.ctx.s.baseCurrency, ...(t.months ? { cuotas: t.months } : {}), tipo: t.type, categoria: d.ctx.cat.get(t.categoryId ?? '')?.name ?? null, cuenta: d.ctx.acc.get(t.accountId)?.name ?? null })
        }
        return { encontrados: count, total: units(total), movimientos: out }
      },
    },
    {
      name: 'resumen_periodo',
      description: 'Ingresos por fuente, gastos por categoría y ganancia de cada negocio entre dos fechas (por defecto, el periodo actual).',
      inputSchema: { type: 'object', properties: { desde: { type: 'string' }, hasta: { type: 'string' } } },
      execute: (i) => {
        noteTool('Revisó un resumen')
        const { s, d } = ctxNow()
        const p = periodFor(todayISO(), s.startDay)
        const from = isISODate(i.desde) ? i.desde : p.start
        const to = isISODate(i.hasta) ? i.hasta : p.end
        const sum = summarize(d.ctx, from, to)
        return {
          desde: from,
          hasta: to,
          ingresos: units(sum.income),
          gastos: units(sum.expense),
          neto: units(sum.net),
          por_grupo: { necesidades: units(sum.byGroup.needs), deseos: units(sum.byGroup.wants), ahorro: units(sum.byGroup.savings), negocios: units(sum.bizExpense) },
          negocios: [...sum.biz.entries()].map(([id, b]) => ({ negocio: d.ctx.biz.get(id)?.name ?? id, entro: units(b.income), gasto: units(b.expense), ganancia: units(b.income - b.expense) })),
          por_fuente_de_ingreso: [...sum.incomeByCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, v]) => ({ fuente: d.ctx.cat.get(id)?.name ?? id, monto: units(v) })),
          por_categoria: [...sum.byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([id, v]) => ({ categoria: d.ctx.cat.get(id)?.name ?? id, monto: units(v) })),
          principales_comercios: [...sum.byPayee.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([p2, v]) => ({ comercio: p2, monto: units(v) })),
        }
      },
    },
    {
      name: 'presupuesto_actual',
      description: 'Límites de presupuesto del periodo actual: gastado, disponible y ritmo por categoría.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        noteTool('Revisó tu presupuesto')
        const { d } = ctxNow()
        return {
          lineas: d.lines.map((l) => ({ categoria: l.cat.name, id: l.cat.id, limite: units(l.available), gastado: units(l.spent), libre: units(l.left), ritmo: l.pace })),
          flexible: { limite: units(d.sts.flexBudget), gastado: units(d.sts.flexSpent) },
        }
      },
    },
    {
      name: 'proyeccion_saldo',
      description: 'Proyección del saldo de las cuentas de uso diario para los próximos 30 días, con pagos e ingresos programados.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        noteTool('Proyectó tu saldo')
        const { d } = ctxNow()
        return {
          hoy: units(d.fc.start),
          en_30_dias: units(d.fc.end),
          minimo: units(d.fc.min.value),
          fecha_minimo: d.fc.min.date,
          primera_fecha_negativa: d.fc.firstBelow,
          gasto_diario_promedio: units(d.fc.avgDaily),
          eventos: d.fc.events.slice(0, 15).map((e) => ({ fecha: e.date, nombre: e.name, monto: units(e.amount) })),
        }
      },
    },
    {
      name: 'metas_y_deudas',
      description: 'Metas de ahorro (ahorrado, meta, aporte mensual), préstamos (saldo, tasa, cuota) y suscripciones. Las tarjetas están en tarjetas_credito.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        noteTool('Revisó metas y deudas')
        const { data, d } = ctxNow()
        return {
          metas: data.goals.filter((g) => !g.archived).map((g) => ({ nombre: g.name, ahorrado: units(goalSaved(g)), meta: units(g.target), fecha: g.targetDate ?? null, aporte_mensual: units(goalMonthly(g, d.today)) })),
          deudas: data.accounts
            .filter((a) => !a.archived && a.type === 'loan')
            .map((a) => ({ nombre: a.name, moneda: a.currency, saldo: units(Math.max(0, -(d.bal.get(a.id) ?? 0))), tasa_anual: a.apr ?? null, cuota: a.minPayment ? units(a.minPayment) : null })),
          suscripciones: data.recurring.filter((r) => r.active && r.subscription).map((r) => ({ nombre: r.name, monto: units(r.amount), moneda: recurringCurrency(d.ctx, r), frecuencia: r.freq })),
        }
      },
    },
    {
      name: 'tarjetas_credito',
      description: 'Tarjetas de crédito: lo que se debe, cuánto pagar para no generar intereses y hasta qué día, el mínimo, el corte, el límite y las compras en cuotas.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => {
        noteTool('Revisó tus tarjetas')
        const { d } = ctxNow()
        return {
          tarjetas: d.cards.map((c) => ({
            nombre: c.account.name,
            moneda: c.currency,
            estado: CARD_STATUS[c.status],
            debe_hoy: units(c.debt),
            ultimo_corte: c.cut,
            pagar_para_no_generar_intereses: units(c.left),
            pagar_hasta: c.due,
            minimo_que_falta: units(c.minLeft),
            minimo_estimado: c.minFrom === 'estimate',
            comprado_despues_del_corte: units(c.fresh),
            proximo_corte: c.nextCut,
            limite: c.limit === null ? null : units(c.limit),
            tasa_anual: c.apr,
            cuotas: instalments(c).map((p) => ({ compra: p.tx.payee, van: p.done, de: p.months, cada_una: units(p.part), falta: units(p.left) })),
          })),
        }
      },
    },
    {
      name: 'mensualidades_clientes',
      description: 'Clientes que pagan una mensualidad o cuota: monto, día de cobro, si pagaron un mes, qué meses deben y cuándo es su próximo cobro.',
      inputSchema: { type: 'object', properties: { mes: { type: 'string', description: 'YYYY-MM; por defecto, el mes actual' } } },
      execute: (i) => {
        noteTool('Revisó tus mensualidades')
        const { data, s, d } = ctxNow()
        const month = isISODate(`${str(i.mes, 7)}-01`) ? `${str(i.mes, 7)}-01` : d.today
        const f = feeMonth(data, s, month, d.today)
        return {
          mes: month.slice(0, 7),
          pagaron: f.paid,
          con_cobro_este_mes: f.count,
          cobrado: units(f.collected),
          por_cobrar_del_mes: units(f.expected - f.collected),
          atrasado_en_total: units(f.late),
          clientes: f.rows.slice(0, 60).map(({ c, fee, state, owed, left, next }) => ({
            cliente: c.name,
            concepto: c.concept || null,
            monto: units(c.amount),
            moneda: c.currency ?? s.baseCurrency,
            cada: c.freq,
            dia_de_cobro: c.day,
            en_pausa: !c.active,
            este_mes: fee && state ? `${FEE_STATUS[state]}${isOpen(fee) && fee.payments.length ? ` (${feesPaid([fee]).toLowerCase()}, faltan ${units(leftOf(fee))})` : ''}` : 'sin cobro',
            debe: owed.length ? feeWords(owed) : null,
            debe_en_total: units(left),
            proximo_cobro: next?.date ?? null,
          })),
        }
      },
    },
    {
      name: 'simular_compra',
      description: 'Evalúa si una compra cabe en el plan: de contado, en cuotas sin intereses o a crédito con tasa anual.',
      inputSchema: {
        type: 'object',
        properties: { precio: { type: 'number' }, forma: { type: 'string', enum: ['contado', 'cuotas', 'credito'] }, meses: { type: 'number' }, tasa_anual: { type: 'number' } },
        required: ['precio'],
      },
      execute: (i) => {
        noteTool('Simuló la compra')
        const { d } = ctxNow()
        const price = cents(i.precio)
        if (!price || price <= 0) return { error: 'precio inválido' }
        const mode: PayMode = i.forma === 'cuotas' ? 'installments' : i.forma === 'credito' ? 'credit' : 'cash'
        const months = Math.max(1, Math.min(60, Math.round(Number(i.meses) || (mode === 'cash' ? 1 : 12))))
        const apr = Math.max(0, Math.min(300, Number(i.tasa_anual) || 60))
        const r = simulate(d.ctx, d.sts, d.fc, d.worth, { price, mode, months, apr })
        addCard({ kind: 'sim', id: uid(8), price, mode, months, result: r })
        return { veredicto: r.verdict, mensualidad: units(r.monthly), costo_total: units(r.totalCost), intereses: units(r.interestCost), queda_en_periodo: units(r.leftAfter), saldo_minimo_30d: units(r.minAfter), razones: r.reasons }
      },
    },
    {
      name: 'proponer_movimiento',
      description: 'Propone registrar un gasto, ingreso o transferencia, en la moneda de la cuenta. La persona lo confirma en la app.',
      inputSchema: {
        type: 'object',
        properties: {
          monto: { type: 'number' },
          tipo: { type: 'string', enum: ['gasto', 'ingreso', 'transferencia'] },
          concepto: { type: 'string' },
          categoria: { type: 'string', description: 'id o nombre' },
          cuenta: { type: 'string', description: 'id o nombre de la cuenta' },
          cuenta_destino: { type: 'string', description: 'solo para transferencias' },
          fecha: { type: 'string', description: 'YYYY-MM-DD; por defecto hoy' },
          cuotas: { type: 'number', description: 'solo para compras con tarjeta de crédito en cuotas: cuántas son; el monto es el total' },
        },
        required: ['monto', 'tipo'],
      },
      execute: (i) => {
        const { data } = ctxNow()
        const today = todayISO()
        const amount = cents(i.monto)
        if (!amount || amount <= 0) return { error: 'monto inválido' }
        const type = i.tipo === 'ingreso' ? 'income' : i.tipo === 'transferencia' ? 'transfer' : 'expense'
        const payee = prettyPayee(str(i.concepto)) || (type === 'transfer' ? 'Transferencia' : type === 'income' ? 'Ingreso' : 'Gasto')
        const acc = findAcc(data, i.cuenta)?.id ?? defaultAccount(data, today, type)
        if (!acc) return { error: 'No hay cuentas. Pide a la persona que cree una en Cuentas.' }
        const date: ISODate = isISODate(i.fecha) && i.fecha <= addDays(today, 1) ? i.fecha : today
        const tx: Tx = { id: uid(), date, amount, type, accountId: acc, payee, source: 'ai', createdAt: Date.now() }
        if (type === 'transfer') {
          const to = findAcc(data, i.cuenta_destino)
          if (!to || to.id === acc) return { error: 'Falta una cuenta de destino distinta.' }
          tx.toAccountId = to.id
        } else {
          const c = findCat(data, i.categoria, type) ?? data.categories.find((x) => x.id === guessCategory(data, payee, type).id)
          if (c) tx.categoryId = c.id
          const months = Math.round(Number(i.cuotas) || 0)
          if (months > 1 && months <= 60 && type === 'expense' && data.accounts.some((a) => a.id === acc && a.type === 'credit')) tx.months = months
        }
        addCard({ kind: 'tx', id: uid(8), tx, status: 'pending' })
        return { propuesto: true, nota: 'Se muestra una tarjeta para que la persona confirme.' }
      },
    },
    {
      name: 'proponer_presupuesto',
      description: 'Propone límites mensuales por categoría. La persona los aplica en la app.',
      inputSchema: {
        type: 'object',
        properties: { limites: { type: 'array', items: { type: 'object', properties: { categoria: { type: 'string' }, monto: { type: 'number' } }, required: ['categoria', 'monto'] } } },
        required: ['limites'],
      },
      execute: (i) => {
        const { data } = ctxNow()
        const items: { categoryId: string; amount: number }[] = []
        if (Array.isArray(i.limites))
          for (const it of (i.limites as unknown[]).slice(0, 25)) {
            const o = (it ?? {}) as Record<string, unknown>
            const c = findCat(data, o.categoria, 'expense')
            const a = cents(o.monto)
            if (c && a && a > 0 && !items.some((x) => x.categoryId === c.id)) items.push({ categoryId: c.id, amount: a })
          }
        if (!items.length) return { error: 'Ninguna categoría válida.' }
        addCard({ kind: 'budget', id: uid(8), items, status: 'pending' })
        return { propuesto: true, categorias: items.length }
      },
    },
  ]
}

// --- sending ---------------------------------------------------------------------------------------

function toTurns(history: Msg[]): ChatTurn[] {
  const turns: ChatTurn[] = []
  for (const m of history) {
    if (m.pending || (m.role === 'assistant' && !m.text && !m.cards.length)) continue
    let content = m.text
    if (m.role === 'assistant' && m.cards.length) {
      const notes = m.cards.map((c) => (c.kind === 'tx' ? `[propuesta de movimiento: ${c.tx.payee} ${units(c.tx.amount)} · ${c.status === 'saved' ? 'guardado' : c.status === 'dismissed' ? 'descartado' : 'sin confirmar'}]` : c.kind === 'budget' ? `[propuesta de presupuesto · ${c.status === 'saved' ? 'aplicada' : c.status === 'dismissed' ? 'descartada' : 'sin confirmar'}]` : `[simulación de compra de ${units(c.price)}: ${c.result.verdict}]`))
      content = `${content}\n${notes.join('\n')}`.trim()
    }
    if (!content) continue
    const last = turns[turns.length - 1]
    if (last && last.role === m.role) last.content += `\n${content}`
    else turns.push({ role: m.role, content })
  }
  const recent = turns.slice(-16)
  // The window must open and close on the person's words.
  while (recent.length && recent[0].role !== 'user') recent.shift()
  return recent
}

export async function send(text: string) {
  const q = text.trim().slice(0, 2000)
  if (!q || current) return
  const sample = getSample()
  const user: Msg = { id: uid(), role: 'user', text: q, cards: [] }
  const bot: Msg = { id: uid(), role: 'assistant', text: '', cards: [], pending: true }
  set([...msgs, user, bot])
  if (!sample) {
    patch(bot.id, { pending: false, error: 'La IA no está disponible en esta vista.' })
    return
  }
  const turns = toTurns(msgs.filter((m) => m.id !== bot.id))
  turns[0] = { role: 'user', content: `${PREAMBLE}\n${context().text}\n\n---\n${turns[0].content}` }
  const ac = new AbortController()
  current = ac
  let live = ''
  const onText = ({ text: whole }: { text: string }) => {
    if (/^thinking/i.test(whole.trim())) return
    live = whole
    patch(bot.id, { text: live })
  }
  try {
    // Tool calls are never cached; a plain chat turn opts out of the 5-minute replay.
    const r = aiCaps().tools
      ? await sample(turns, { signal: ac.signal, tools: makeTools(bot.id), modelTier: 'default', onText })
      : await sample(turns, { signal: ac.signal, modelTier: 'default', cache: false, onText })
    patch(bot.id, { pending: false, text: (r.text || live).trim() })
  } catch (e) {
    if (ac.signal.aborted) patch(bot.id, { pending: false, text: live.trim(), stopped: true })
    else {
      const msg = aiError(e)
      patch(bot.id, { pending: false, text: live.trim(), error: msg || undefined, stopped: !msg })
    }
  } finally {
    if (current === ac) current = null
    for (const f of subs) f()
  }
}

export const fmtCardMoney = (c: number) => {
  const s = store.data.settings
  return fmtMoney(c, s?.baseCurrency ?? HOME.currency, s?.locale ?? HOME.locale)
}
