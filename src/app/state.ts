import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Account, AppData, Business, Category, Goal, Receivable, Recurring, Settings, Tx } from '../data/types'
import { useData, useSettings } from '../data/store'
import { todayISO, type ISODate } from '../lib/dates'
import * as F from '../engine/finance'
import { buildInsights, health, type Health, type Insight } from '../engine/insights'
import { detectRecurring, dueToConfirm, upcoming, type Detected, type Upcoming } from '../engine/recurring'

// --- Routes (plain #name hashes) ---------------------------------------------------

export const ROUTES = ['inicio', 'movimientos', 'presupuesto', 'metas', 'recurrentes', 'negocios', 'cuentas', 'reportes', 'deudas', 'medeben', 'asistente', 'ajustes'] as const
export type Route = (typeof ROUTES)[number]

const readRoute = (): Route => {
  const h = location.hash.replace(/^#/, '') as Route
  return (ROUTES as readonly string[]).includes(h) ? h : 'inicio'
}
let route: Route = readRoute()
const routeSubs = new Set<() => void>()
window.addEventListener('hashchange', () => {
  const r = readRoute()
  if (r !== route) {
    route = r
    for (const f of routeSubs) f()
    window.scrollTo({ top: 0 })
  }
})

export function useRoute(): Route {
  return useSyncExternalStore(
    (f) => {
      routeSubs.add(f)
      return () => routeSubs.delete(f)
    },
    () => route,
  )
}

export function go(r: Route) {
  if (location.hash !== `#${r}`) location.hash = r
  route = r
  for (const f of routeSubs) f()
  window.scrollTo({ top: 0 })
}

/** Opens a screen at one of its sections (an element id), once the screen has drawn it. */
export function goTo(r: Route, section: string) {
  go(r)
  let tries = 0
  const find = () => {
    const el = document.getElementById(section)
    if (!el) {
      if (++tries < 60) requestAnimationFrame(find)
      return
    }
    el.scrollIntoView({ block: 'start' })
    // A field gets the focus only with a mouse: on a phone it would pop the keyboard up over the section.
    if (matchMedia('(pointer: fine)').matches) el.querySelector<HTMLElement>('input:not([type=hidden]), button')?.focus({ preventScroll: true })
  }
  requestAnimationFrame(find)
}

// --- A tiny global store for sheets and cross-screen filters ------------------------

export type SheetState =
  | { kind: 'tx'; tx?: Tx; draft?: Partial<Tx> }
  | { kind: 'capture'; mode?: 'text' | 'voice' | 'photo' | 'paste'; text?: string }
  | { kind: 'account'; account?: Account }
  | { kind: 'adjust'; account: Account }
  | { kind: 'goal'; goal?: Goal }
  | { kind: 'contribute'; goal: Goal }
  | { kind: 'recurring'; rec?: Recurring; draft?: Partial<Recurring> }
  | { kind: 'budget'; categoryId: string }
  | { kind: 'category'; category?: Category; draft?: Partial<Category> }
  | { kind: 'business'; business?: Business }
  | { kind: 'owed'; owed?: Receivable; draft?: Partial<Receivable> }
  | { kind: 'owedPay'; owed: Receivable }
  | { kind: 'owedNote'; person: string }
  | { kind: 'simulate' }
  | { kind: 'csv' }
  | { kind: 'palette' }
  | { kind: 'more' }
  | { kind: 'shortcuts' }

export interface TxFilter {
  q?: string
  categoryId?: string
  accountId?: string
  type?: 'expense' | 'income' | 'transfer'
  from?: ISODate
  to?: ISODate
  uncategorized?: boolean
}

interface UIState {
  sheet: SheetState | null
  filter: TxFilter
  /** Bumped on every filter request so the list screen starts from it. */
  filterSeq: number
  privacy: boolean
}

let ui: UIState = { sheet: null, filter: {}, filterSeq: 0, privacy: readPrivacy() }
const uiSubs = new Set<() => void>()
function setUI(p: Partial<UIState>) {
  ui = { ...ui, ...p }
  for (const f of uiSubs) f()
}
export function useUI(): UIState {
  return useSyncExternalStore(
    (f) => {
      uiSubs.add(f)
      return () => uiSubs.delete(f)
    },
    () => ui,
  )
}
export const openSheet = (sheet: SheetState) => setUI({ sheet })
export const closeSheet = () => setUI({ sheet: null })
export const setFilter = (filter: TxFilter) => setUI({ filter, filterSeq: ui.filterSeq + 1 })
export function showTxs(filter: TxFilter) {
  setUI({ filter, filterSeq: ui.filterSeq + 1 })
  go('movimientos')
}

function readPrivacy(): boolean {
  try {
    return localStorage.getItem('caudal:v1:privacy') === '1'
  } catch {
    return false
  }
}
export function togglePrivacy() {
  const v = !ui.privacy
  try {
    localStorage.setItem('caudal:v1:privacy', v ? '1' : '0')
  } catch {
    /* ignore */
  }
  setUI({ privacy: v })
}

// --- Today, refreshed at midnight and when the page comes back -------------------------

export function useToday(): ISODate {
  const [d, setD] = useState(todayISO)
  useEffect(() => {
    const tick = () => setD(todayISO())
    const now = new Date()
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5)
    const t = window.setTimeout(tick, next.getTime() - now.getTime())
    const vis = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [d])
  return d
}

// --- Everything the screens derive from the data -------------------------------------------

export interface Derived {
  ctx: F.Ctx
  today: ISODate
  bal: Map<string, number>
  worth: F.Worth
  cur: F.Summary
  lines: F.BudgetLine[]
  sts: F.SafeToSpend
  fc: F.Forecast
  insights: Insight[]
  health: Health
  detected: Detected[]
  due: Recurring[]
  soon: Upcoming[]
}

export function derive(data: AppData, s: Settings, today: ISODate): Derived {
  const ctx = F.makeCtx(data, s, today)
  const bal = F.balances(ctx)
  const worth = F.worth(ctx, bal)
  const cur = F.summarize(ctx, ctx.period.start, ctx.period.end)
  const lines = F.budgetLines(ctx, ctx.period, cur)
  const sts = F.safeToSpend(ctx, worth)
  const fc = F.forecast(ctx, worth, 30)
  const detected = detectRecurring(data, today)
  return {
    ctx,
    today,
    bal,
    worth,
    cur,
    lines,
    sts,
    fc,
    detected,
    insights: buildInsights(ctx, cur, lines, fc, sts, detected),
    health: health(ctx, worth, lines, fc),
    due: dueToConfirm(data, today),
    soon: upcoming(data, today, 14),
  }
}

// One derivation per data version, shared by every component that asks for it.
let memo: { data: AppData; s: Settings; today: ISODate; d: Derived } | null = null
export function derivedFor(data: AppData, s: Settings, today: ISODate): Derived {
  if (memo && memo.data === data && memo.s === s && memo.today === today) return memo.d
  const d = derive(data, s, today)
  memo = { data, s, today, d }
  return d
}

export function useDerived(): Derived {
  const data = useData()
  const s = useSettings()
  const today = useToday()
  return derivedFor(data, s, today)
}
