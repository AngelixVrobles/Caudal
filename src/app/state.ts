import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Account, AppData, Business, Category, Client, Goal, Receivable, Recurring, Settings, Tx } from '../data/types'
import { store, useData, useSettings } from '../data/store'
import { todayISO, type ISODate } from '../lib/dates'
import * as F from '../engine/finance'
import { comingUp, type Coming } from '../engine/agenda'
import { cardStates, type CardState } from '../engine/cards'
import { buildInsights, health, type Health, type Insight } from '../engine/insights'
import { detectRecurring, dueToConfirm, type Detected } from '../engine/recurring'
import { navigate } from './layers'

// --- Routes (plain #name hashes) ---------------------------------------------------

export const ROUTES = ['inicio', 'movimientos', 'presupuesto', 'tarjetas', 'metas', 'recurrentes', 'negocios', 'mensualidades', 'cuentas', 'reportes', 'deudas', 'medeben', 'asistente', 'ajustes'] as const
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
  navigate(`#${r}`)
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
  | { kind: 'account'; account?: Account; draft?: Partial<Account> }
  | { kind: 'cardPay'; account: Account }
  | { kind: 'statement'; account: Account }
  | { kind: 'adjust'; account: Account }
  | { kind: 'goal'; goal?: Goal }
  | { kind: 'contribute'; goal: Goal }
  | { kind: 'recurring'; rec?: Recurring; draft?: Partial<Recurring> }
  | { kind: 'confirm'; rec: Recurring }
  | { kind: 'budget'; categoryId: string }
  | { kind: 'category'; category?: Category; draft?: Partial<Category> }
  | { kind: 'business'; business?: Business }
  | { kind: 'owed'; owed?: Receivable; draft?: Partial<Receivable>; takeOut?: boolean }
  | { kind: 'owedPay'; owed: Receivable }
  | { kind: 'owedNote'; person: string; clientId?: string }
  | { kind: 'client'; client?: Client; draft?: Partial<Client> }
  | { kind: 'clientView'; clientId: string }
  | { kind: 'feePay'; clientId: string; feeId?: string }
  | { kind: 'feesImport' }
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

/** One open window. The last one is on top; the ones before it wait underneath, with what was typed in them. */
export interface OpenSheet {
  id: number
  sheet: SheetState
  /** Runs when the window finishes (saved, archived, deleted), with the id of what it saved. */
  onDone?: (savedId?: string) => void
}

interface UIState {
  sheets: readonly OpenSheet[]
  filter: TxFilter
  /** Bumped on every filter request so the list screen starts from it. */
  filterSeq: number
  privacy: boolean
}

let ui: UIState = { sheets: [], filter: {}, filterSeq: 0, privacy: readPrivacy() }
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
let sheetSeq = 0
/** Opens a window. Over another one, that one waits underneath and comes back when this one closes. */
export function openSheet(sheet: SheetState, onDone?: OpenSheet['onDone']) {
  setUI({ sheets: [...ui.sheets, { id: ++sheetSeq, sheet, onDone }] })
}
/** The X, Esc, a tap outside or Back: this window goes, the one it was opened from stays. */
export function closeSheet(id: number) {
  const i = ui.sheets.findIndex((x) => x.id === id)
  if (i >= 0) setUI({ sheets: ui.sheets.slice(0, i) })
}
/** The window did its job. The one it was opened from decides what comes next; by default it comes back. */
export function finishSheet(id: number, savedId?: string) {
  const done = ui.sheets.find((x) => x.id === id)?.onDone
  closeSheet(id)
  done?.(savedId)
}
/** Every window at once, to the screen behind them. */
export const closeSheets = () => setUI({ sheets: [] })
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
    const tick = () => {
      store.newDay()
      setD(todayISO())
    }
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
  /** The credit cards in use, the most urgent first. */
  cards: CardState[]
  worth: F.Worth
  cur: F.Summary
  lines: F.BudgetLine[]
  sts: F.SafeToSpend
  fc: F.Forecast
  insights: Insight[]
  health: Health
  detected: Detected[]
  due: Recurring[]
  /** What is coming in the next 14 days: scheduled payments and income, and the cards to pay. */
  soon: Coming[]
}

export function derive(data: AppData, s: Settings, today: ISODate): Derived {
  const ctx = F.makeCtx(data, s, today)
  const bal = F.balances(ctx)
  const cards = cardStates(ctx, bal)
  const worth = F.worth(ctx, bal, today, cards)
  const cur = F.summarize(ctx, ctx.period.start, ctx.period.end)
  const lines = F.budgetLines(ctx, ctx.period, cur)
  const sts = F.safeToSpend(ctx, worth)
  const fc = F.forecast(ctx, worth, 30)
  const detected = detectRecurring(data, today)
  return {
    ctx,
    today,
    bal,
    cards,
    worth,
    cur,
    lines,
    sts,
    fc,
    detected,
    insights: buildInsights(ctx, cur, lines, fc, sts, detected, cards),
    health: health(ctx, worth, lines, fc, cards),
    due: dueToConfirm(data, today),
    soon: comingUp(ctx, worth.dues, 14),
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
