import { ArrowLeftRight, ChartColumnBig, ChartPie, House, Landmark, Repeat, Settings, Sparkles, Target, TrendingDown, type LucideIcon } from 'lucide-react'
import type { Route } from './state'
import { WEB } from './target'

export interface RouteMeta {
  id: Route
  label: string
  icon: LucideIcon
  /** Single key used after "G" to jump here. */
  key: string
  hint: string
}

const ALL: RouteMeta[] = [
  { id: 'inicio', label: 'Inicio', icon: House, key: 'i', hint: 'Disponible hoy, alertas y resumen' },
  { id: 'movimientos', label: 'Movimientos', icon: ArrowLeftRight, key: 'm', hint: 'Gastos, ingresos y transferencias' },
  { id: 'presupuesto', label: 'Presupuesto', icon: ChartPie, key: 'p', hint: 'Límites y cómo vas este mes' },
  { id: 'metas', label: 'Metas', icon: Target, key: 'e', hint: 'Ahorro para lo que importa' },
  { id: 'recurrentes', label: 'Recurrentes', icon: Repeat, key: 'r', hint: 'Suscripciones, pagos fijos e ingresos' },
  { id: 'cuentas', label: 'Cuentas', icon: Landmark, key: 'c', hint: 'Saldos y patrimonio' },
  { id: 'reportes', label: 'Reportes', icon: ChartColumnBig, key: 'o', hint: 'Flujo, categorías y tendencias' },
  { id: 'deudas', label: 'Deudas', icon: TrendingDown, key: 'd', hint: 'Plan para salir de deudas' },
  { id: 'asistente', label: 'Asistente', icon: Sparkles, key: 'a', hint: 'Pregunta lo que sea sobre tu dinero' },
  { id: 'ajustes', label: 'Ajustes', icon: Settings, key: 's', hint: 'Moneda, método, privacidad y datos' },
]

/** The web app has no assistant: it needs Claude. */
export const NAV: RouteMeta[] = WEB ? ALL.filter((n) => n.id !== 'asistente') : ALL

export const navOf = (r: Route) => NAV.find((n) => n.id === r) ?? NAV[0]
