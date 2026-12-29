import { useSyncExternalStore } from 'react'
import { use, errCode, type DB, type UserCap } from '../app/platform'
import { isISODate, monthKey, parseISO, todayISO } from '../lib/dates'
import type { Account, AppData, Budget, Business, Category, Client, Goal, ListDoc, Receivable, Recurring, Rule, Settings, Tx, TxType, Split } from './types'
import { LIST_DOCS } from './types'
import { defaultCategories } from './defaults'
import { isFeeFreq, withCharges } from '../engine/clients'
import { mergeGoal } from '../engine/goals'
import { mergeOwed } from '../engine/owed'

// ---------------------------------------------------------------------------
// Storage layout (per viewer, private): data/users/<uid>/<doc>
//   settings            the Settings object (top-level keys, update-merged)
//   accounts | categories | budgets | goals | recurring | rules | businesses | clients | receivables
//                       { items: { <id>: item | null } }  (null = deleted)
//   tx-YYYY-MM          { items: { <id>: [compact tx array] | null } }
// Writes are partial patches sent with update() (merge), one at a time per
// document, created with set() only when the document does not exist yet.
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>
export type DocJson = Json
const isPlain = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

/** Apply a patch: nested objects merge, null deletes, everything else replaces. */
function applyPatch(base: Json, patch: Json): Json {
  const out: Json = { ...base }
  for (const k of Object.keys(patch)) {
    const v = patch[k]
    if (v === null) delete out[k]
    else if (isPlain(v)) out[k] = applyPatch(isPlain(base[k]) ? (base[k] as Json) : {}, v)
    else out[k] = v
  }
  return out
}

/** Combine two pending patches; the later one wins, nulls are kept. */
function mergePatch(a: Json, b: Json): Json {
  const out: Json = { ...a }
  for (const k of Object.keys(b)) {
    const v = b[k]
    if (isPlain(v) && isPlain(out[k])) out[k] = mergePatch(out[k] as Json, v)
    else out[k] = v
  }
  return out
}

/** next, plus null for every key the previous version had and next lacks (recursively). */
function withRemovals(prev: unknown, next: unknown): unknown {
  if (!isPlain(next)) return next
  const out: Json = {}
  for (const k of Object.keys(next)) {
    const v = next[k]
    if (v === undefined) continue
    out[k] = isPlain(prev) ? withRemovals(prev[k], v) : withRemovals(undefined, v)
  }
  if (isPlain(prev)) for (const k of Object.keys(prev)) if (!(k in out) && prev[k] !== null) out[k] = null
  return out
}

function stripNulls(v: Json): Json {
  return applyPatch({}, v)
}

const clean = <T extends object>(o: T): T => {
  const out = {} as T
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null) (out as Json)[k] = v
  return out
}

// --- Transactions are stored as compact arrays ----------------------------
const TYPE_CODE: Record<TxType, string> = { expense: 'e', income: 'i', transfer: 't', adjust: 'a' }
const CODE_TYPE: Record<string, TxType> = { e: 'expense', i: 'income', t: 'transfer', a: 'adjust' }

export function encodeTx(t: Tx): unknown[] {
  return [
    t.date,
    t.amount,
    TYPE_CODE[t.type],
    t.accountId,
    t.toAccountId ?? null,
    t.toAmount ?? null,
    t.categoryId ?? null,
    t.payee,
    t.note ?? null,
    t.tags?.length ? t.tags : null,
    t.splits?.length ? t.splits.map((s) => [s.categoryId, s.amount, s.note ?? null]) : null,
    t.recurringId ?? null,
    t.source,
    t.createdAt,
    // Only card purchases in instalments carry it: every other movement keeps the shape it has always had.
    ...(t.months && t.months > 1 ? [t.months] : []),
  ]
}

export function decodeTx(id: string, a: unknown): Tx | null {
  if (!Array.isArray(a) || typeof a[0] !== 'string' || typeof a[1] !== 'number') return null
  const splits = Array.isArray(a[10])
    ? (a[10] as unknown[])
        .filter(Array.isArray)
        .map((s) => clean<Split>({ categoryId: String((s as unknown[])[0]), amount: Number((s as unknown[])[1]) || 0, note: ((s as unknown[])[2] as string) ?? undefined }))
    : undefined
  return clean<Tx>({
    id,
    date: a[0],
    amount: a[1],
    type: CODE_TYPE[String(a[2])] ?? 'expense',
    accountId: String(a[3] ?? ''),
    toAccountId: (a[4] as string) ?? undefined,
    toAmount: typeof a[5] === 'number' ? a[5] : undefined,
    categoryId: (a[6] as string) ?? undefined,
    payee: String(a[7] ?? ''),
    note: (a[8] as string) ?? undefined,
    tags: Array.isArray(a[9]) ? (a[9] as unknown[]).map(String) : undefined,
    splits,
    recurringId: (a[11] as string) ?? undefined,
    months: typeof a[14] === 'number' && a[14] > 1 ? Math.round(a[14]) : undefined,
    source: (a[12] as Tx['source']) ?? 'manual',
    createdAt: typeof a[13] === 'number' ? a[13] : 0,
  })
}

export const txDocId = (date: string) => `tx-${monthKey(date)}`

// --- Store -----------------------------------------------------------------

export type SyncMode = 'starting' | 'db' | 'local'
export interface SyncStatus {
  mode: SyncMode
  /** Data on screen is good enough to show (confirmed, or a cached copy with settings). */
  ready: boolean
  /** The store has answered at least once. */
  confirmed: boolean
  slow: boolean
  error: string | null
  pending: number
  readOnly: boolean
}

const EMPTY: AppData = { settings: null, accounts: [], categories: [], budgets: {}, goals: [], recurring: [], rules: [], businesses: [], clients: [], receivables: [], txs: [] }
const LS_PREFIX = 'caudal:v1:'

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(LS_PREFIX + key)
  } catch {
    return null
  }
}
/** False when the browser refused the write (storage full or blocked). */
function lsSet(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(LS_PREFIX + key)
    else localStorage.setItem(LS_PREFIX + key, value)
    return true
  } catch {
    return false
  }
}

export type WriteErrorHandler = (code: string) => void

class Store {
  private listeners = new Set<() => void>()
  private server = new Map<string, Json>()
  private queue = new Map<string, Json>()
  private sending = new Map<string, Json>()
  private sent = new Map<string, Json>()
  private retries = new Map<string, number>()
  private effective = new Map<string, Json>()
  private decoded = new WeakMap<Json, unknown>()
  private db: DB | null = null
  private uid: string | null = null
  private unsub: (() => void) | null = null
  private slowTimer = 0
  private persistTimer = 0
  private persistFailed = false
  private started = false
  /** The day `data` was worked out for: what clients owe goes up to it. */
  private day = ''
  onWriteError: WriteErrorHandler | null = null
  /** The web app's device sync: hears every local change, as the patch that made it. */
  onLocalPatch: ((docId: string, patch: Json, before: Json | undefined) => void) | null = null

  data: AppData = EMPTY
  status: SyncStatus = { mode: 'starting', ready: false, confirmed: false, slow: false, error: null, pending: 0, readOnly: false }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  getData = () => this.data
  getStatus = () => this.status

  private emit() {
    for (const l of this.listeners) l()
  }
  private setStatus(p: Partial<SyncStatus>) {
    this.status = { ...this.status, ...p }
  }

  get userId() {
    return this.uid
  }

  async start() {
    if (this.started) return
    this.started = true
    this.slowTimer = window.setTimeout(() => {
      if (!this.status.confirmed) {
        this.setStatus({ slow: true })
        this.emit()
      }
    }, 10_000)
    const [db, user] = await Promise.all([use<DB>('db'), use<UserCap>('user')])
    let id: string | null = null
    try {
      id = user ? await user.id() : null
    } catch {
      id = null
    }
    if (db && id) {
      this.db = db
      this.uid = id
      this.setStatus({ mode: 'db' })
      this.loadCache()
      this.listen()
    } else {
      window.clearTimeout(this.slowTimer)
      this.setStatus({ mode: 'local', confirmed: true, ready: true, slow: false })
      this.loadCache()
    }
    this.recompute()
    this.emit()
  }

  private cacheKey() {
    return this.status.mode === 'db' && this.uid ? `cache:${this.uid}` : 'local'
  }

  private loadCache() {
    const raw = lsGet(this.cacheKey())
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as { v: number; docs: Record<string, Json> }
      if (parsed?.v === 1 && isPlain(parsed.docs)) {
        this.server = new Map(Object.entries(parsed.docs).filter(([, v]) => isPlain(v)))
        if (this.status.mode === 'db' && this.server.has('settings')) this.setStatus({ ready: true })
      }
    } catch {
      /* ignore a damaged cache */
    }
  }

  private schedulePersist() {
    window.clearTimeout(this.persistTimer)
    this.persistTimer = window.setTimeout(() => this.persistNow(), 400)
  }

  private persistNow() {
    this.persistTimer = 0
    const ok = lsSet(this.cacheKey(), JSON.stringify({ v: 1, docs: Object.fromEntries(this.effective) }))
    // With the account, this copy is only a cache. In local mode it is the data itself: say so once.
    if (!ok && this.status.mode === 'local' && !this.persistFailed) this.onWriteError?.('local_full')
    this.persistFailed = !ok
  }

  /** Write a pending local copy right away: the page is closing or going to the background. */
  persistPending() {
    if (!this.persistTimer) return
    window.clearTimeout(this.persistTimer)
    this.persistNow()
  }

  private listen() {
    if (!this.db || !this.uid) return
    const col = this.db.collection(`data/users/${this.uid}`)
    this.unsub?.()
    this.unsub = col.onSnapshot(
      (snap) => {
        const next = new Map<string, Json>()
        for (const d of snap.docs) {
          const v = d.data()
          if (v && isPlain(v)) next.set(d.id, v)
        }
        this.server = next
        this.sent.clear()
        const confirmed = this.status.confirmed || !snap.metadata.fromCache
        if (confirmed && !this.status.confirmed) window.clearTimeout(this.slowTimer)
        this.setStatus({ confirmed, ready: confirmed || next.has('settings'), slow: confirmed ? false : this.status.slow })
        this.recompute()
        this.emit()
        this.schedulePersist()
        if (confirmed) for (const docId of this.queue.keys()) void this.flush(docId)
      },
      (e) => {
        window.clearTimeout(this.slowTimer)
        const code = e?.code ?? 'unavailable'
        this.setStatus({ error: code, slow: false, readOnly: code === 'revoked' || code === 'not_granted' })
        this.emit()
        if (code === 'unavailable') window.setTimeout(() => this.listen(), 4000 + Math.random() * 3000)
      },
    )
  }

  // --- materialization ------------------------------------------------------

  private recompute() {
    const ids = new Set<string>([...this.server.keys(), ...this.sent.keys(), ...this.sending.keys(), ...this.queue.keys()])
    const eff = new Map<string, Json>()
    for (const id of ids) {
      let doc = this.server.get(id) ?? {}
      for (const layer of [this.sent, this.sending, this.queue]) {
        const p = layer.get(id)
        if (p) doc = applyPatch(doc, p)
      }
      eff.set(id, doc)
    }
    this.effective = eff

    const settingsRaw = eff.get('settings')
    const settings = settingsRaw && typeof settingsRaw.baseCurrency === 'string' ? (this.decodeOnce(settingsRaw, () => decodeSettings(settingsRaw)) as Settings) : null

    const list = <T>(docId: ListDoc, dec: (id: string, v: unknown) => T | null): T[] => {
      const d = eff.get(docId)
      if (!d) return []
      return this.decodeOnce(d, () => {
        const items = isPlain(d.items) ? d.items : {}
        const out: T[] = []
        for (const [id, v] of Object.entries(items)) {
          if (v === null || v === undefined) continue
          const x = dec(id, v)
          if (x) out.push(x)
        }
        return out
      }) as T[]
    }

    // A movement in two months at once was written on two devices (a client's fee marked as paid on both, each with its date): the last one counts.
    const byId = new Map<string, Tx>()
    for (const [id, d] of eff) {
      if (!id.startsWith('tx-')) continue
      const arr = this.decodeOnce(d, () => {
        const items = isPlain(d.items) ? d.items : {}
        const out: Tx[] = []
        for (const [tid, v] of Object.entries(items)) {
          if (v === null || v === undefined) continue
          const t = decodeTx(tid, v)
          if (t) out.push(t)
        }
        return out
      }) as Tx[]
      for (const t of arr) {
        const had = byId.get(t.id)
        if (!had || had.createdAt < t.createdAt) byId.set(t.id, t)
      }
    }
    const txs = [...byId.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt))

    const budgetsArr = list<Budget>('budgets', decodeBudget)
    const budgets: Record<string, Budget> = {}
    for (const b of budgetsArr) budgets[b.categoryId] = b

    this.day = todayISO()
    const clients = list<Client>('clients', decodeClient).sort((a, b) => a.name.localeCompare(b.name, 'es') || a.createdAt - b.createdAt)
    this.data = {
      settings,
      accounts: list<Account>('accounts', decodeObj<Account>).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
      // Until the person edits a category, the starter set lives in memory only (never written on load).
      categories: (eff.has('categories') ? list<Category>('categories', decodeObj<Category>) : starterCategories()).sort((a, b) => a.order - b.order),
      budgets,
      goals: list<Goal>('goals', decodeGoal).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
      recurring: list<Recurring>('recurring', decodeRecurring).sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1)),
      rules: list<Rule>('rules', decodeObj<Rule>),
      businesses: list<Business>('businesses', decodeObj<Business>).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
      clients,
      // The clients' charges up to today go with the rest of what people owe: worked out here, never written on their own.
      receivables: [...withCharges(list<Receivable>('receivables', decodeReceivable), clients, settings ?? FALLBACK_SETTINGS, this.day)].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt)),
      txs,
    }
    const pending = this.queue.size + this.sending.size
    if (pending !== this.status.pending) this.setStatus({ pending })
  }

  /** Midnight passed with the app open, or it came back on another day: today's charges. */
  newDay() {
    if (this.day === todayISO()) return
    this.recompute()
    this.emit()
  }

  private decodeOnce<T>(doc: Json, fn: () => T): T {
    const hit = this.decoded.get(doc)
    if (hit !== undefined) return hit as T
    const v = fn()
    this.decoded.set(doc, v)
    return v
  }

  // --- writes ---------------------------------------------------------------

  private writeLocal(docId: string, p: Json) {
    const before = this.server.get(docId)
    this.server.set(docId, applyPatch(before ?? {}, p))
    this.onLocalPatch?.(docId, p, before)
  }

  private patch(docId: string, p: Json) {
    if (this.status.readOnly) {
      this.onWriteError?.('revoked')
      return
    }
    if (this.status.mode === 'local' || this.status.mode === 'starting') {
      this.writeLocal(docId, p)
    } else {
      this.queue.set(docId, mergePatch(this.queue.get(docId) ?? {}, p))
    }
    this.recompute()
    this.emit()
    this.schedulePersist()
    if (this.status.mode === 'db') void this.flush(docId)
  }

  private async flush(docId: string) {
    if (this.status.mode !== 'db' || !this.db || !this.uid) return
    // Never write before the store has answered once.
    if (!this.status.confirmed) return
    if (this.sending.has(docId)) return
    const p = this.queue.get(docId)
    if (!p) return
    this.queue.delete(docId)
    this.sending.set(docId, p)
    const ref = this.db.doc(`data/users/${this.uid}/${docId}`)
    let ok = false
    let retryIn = 0
    try {
      try {
        await ref.update(p)
      } catch (e) {
        if (errCode(e) !== 'invalid_argument') throw e
        const snap = await ref.get()
        if (snap.exists) throw e
        await ref.set(stripNulls(p))
      }
      ok = true
      this.retries.delete(docId)
    } catch (e) {
      const code = errCode(e)
      const n = (this.retries.get(docId) ?? 0) + 1
      this.retries.set(docId, n)
      if ((code === 'unavailable' || code === 'resource_exhausted' || code === 'unknown') && n <= 4) {
        this.queue.set(docId, mergePatch(p, this.queue.get(docId) ?? {}))
        retryIn = 800 * 2 ** n + Math.random() * 800
      } else {
        if (code === 'revoked' || code === 'not_granted') this.setStatus({ readOnly: true })
        this.setStatus({ error: code })
        this.onWriteError?.(code)
      }
    } finally {
      this.sending.delete(docId)
      if (ok) this.sent.set(docId, mergePatch(this.sent.get(docId) ?? {}, p))
      this.recompute()
      this.emit()
      if (retryIn) window.setTimeout(() => void this.flush(docId), retryIn)
      else if (this.queue.has(docId)) void this.flush(docId)
    }
  }

  private rawItem(docId: string, id: string): unknown {
    const d = this.effective.get(docId)
    return d && isPlain(d.items) ? (d.items as Json)[id] : undefined
  }

  // --- public actions -------------------------------------------------------

  saveSettings(next: Settings) {
    const prev = this.effective.get('settings') ?? {}
    const full = withRemovals(prev, next) as Json
    const diff: Json = {}
    for (const k of Object.keys(full)) if (JSON.stringify(full[k]) !== JSON.stringify(prev[k])) diff[k] = full[k]
    if (Object.keys(diff).length) this.patch('settings', diff)
  }

  upsert<K extends ListDoc>(kind: K, item: ItemOf<K>) {
    const id = kind === 'budgets' ? (item as Budget).categoryId : (item as { id: string }).id
    const prev = this.rawItem(kind, id)
    this.patch(kind, { items: { [id]: withRemovals(prev, saved(item)) } })
  }

  /** Writes the starter categories, once, right before the person's first category edit. */
  ensureCategories() {
    if (this.effective.has('categories')) return
    this.bulk({ lists: defaultCategories().map((c) => ({ kind: 'categories' as const, item: c })) })
  }

  remove(kind: ListDoc, id: string) {
    this.patch(kind, { items: { [id]: null } })
  }

  /** The months that hold a movement: its own, and any other where a second device wrote it. */
  private monthsOf(t: Tx): string[] {
    const own = txDocId(t.date)
    const out = [own]
    for (const [id, d] of this.effective) if (id !== own && id.startsWith('tx-') && isPlain(d.items) && d.items[t.id]) out.push(id)
    return out
  }

  saveTx(t: Tx, prev?: Tx) {
    const at = txDocId(t.date)
    if (prev) for (const id of this.monthsOf(prev)) if (id !== at) this.patch(id, { items: { [prev.id]: null } })
    this.patch(at, { items: { [t.id]: encodeTx(t) } })
  }

  removeTx(t: Tx) {
    for (const id of this.monthsOf(t)) this.patch(id, { items: { [t.id]: null } })
  }

  /** Many changes at once, one patch per document (imports, demo data, undo). */
  bulk(ops: { txs?: Tx[]; removeTxs?: Tx[]; lists?: { kind: ListDoc; item: unknown }[]; removes?: { kind: ListDoc; id: string }[]; settings?: Settings }) {
    const patches = new Map<string, Json>()
    const add = (docId: string, id: string, v: unknown) => {
      const p = patches.get(docId) ?? { items: {} }
      ;(p.items as Json)[id] = v
      patches.set(docId, p)
    }
    for (const t of ops.removeTxs ?? []) for (const id of this.monthsOf(t)) add(id, t.id, null)
    for (const t of ops.txs ?? []) add(txDocId(t.date), t.id, encodeTx(t))
    for (const r of ops.removes ?? []) add(r.kind, r.id, null)
    for (const l of ops.lists ?? []) {
      const id = l.kind === 'budgets' ? (l.item as Budget).categoryId : (l.item as { id: string }).id
      add(l.kind, id, withRemovals(this.rawItem(l.kind, id), saved(l.item)))
    }
    if (ops.settings) {
      const prev = this.effective.get('settings') ?? {}
      patches.set('settings', withRemovals(prev, ops.settings) as Json)
    }
    for (const [docId, p] of patches) {
      if (this.status.mode === 'db') this.queue.set(docId, mergePatch(this.queue.get(docId) ?? {}, p))
      else this.writeLocal(docId, p)
    }
    this.recompute()
    this.emit()
    this.schedulePersist()
    if (this.status.mode === 'db') for (const docId of patches.keys()) void this.flush(docId)
  }

  /** Delete every document of this viewer (optionally keeping settings). */
  async wipe(keep: string[] = []) {
    const ids = [...this.effective.keys()].filter((id) => !keep.includes(id))
    for (const id of ids) {
      this.queue.delete(id)
      this.sent.delete(id)
    }
    if (this.status.mode === 'db' && this.db && this.uid) {
      // Mark as empty right away, then delete one document at a time.
      for (const id of ids) this.server.delete(id)
      this.recompute()
      this.emit()
      for (const id of ids) {
        try {
          await this.db.doc(`data/users/${this.uid}/${id}`).delete()
        } catch (e) {
          this.onWriteError?.(errCode(e))
        }
      }
    } else {
      for (const id of ids) {
        // Sync hears the wipe as a removal of everything the document held.
        this.onLocalPatch?.(id, withRemovals(this.server.get(id), {}) as Json, this.server.get(id))
        this.server.delete(id)
      }
      this.recompute()
      this.emit()
    }
    this.schedulePersist()
  }

  // --- device sync (web app, local mode) ----------------------------------------------------------

  /** This device's copy of one document. */
  localDoc(docId: string): Json | undefined {
    return this.status.mode === 'db' ? undefined : this.server.get(docId)
  }

  localDocIds(): string[] {
    return this.status.mode === 'db' ? [] : [...this.server.keys()]
  }

  /** Documents from another device, already merged with this one's unsent changes; null or empty removes one. */
  applyRemote(docs: Map<string, Json | null>) {
    if (this.status.mode === 'db' || !docs.size) return
    for (const [id, d] of docs) {
      if (d && Object.keys(d).length) this.server.set(id, d)
      else this.server.delete(id)
    }
    this.recompute()
    this.emit()
    this.schedulePersist()
  }

  /** Everything, as plain JSON, for a backup file. */
  exportAll(): Json {
    return { app: 'caudal', v: 1, exportedAt: new Date().toISOString(), docs: Object.fromEntries(this.effective) }
  }

  /** Restore a backup by merging its items over the current data. */
  importAll(raw: unknown): { ok: boolean; count: number } {
    if (!isPlain(raw) || raw.app !== 'caudal' || !isPlain(raw.docs)) return { ok: false, count: 0 }
    let count = 0
    for (const [docId, doc] of Object.entries(raw.docs)) {
      if (!isPlain(doc)) continue
      if (!(docId === 'settings' || (LIST_DOCS as readonly string[]).includes(docId) || /^tx-\d{4}-\d{2}$/.test(docId))) continue
      if (docId === 'settings') {
        this.patch('settings', stripNulls(doc))
        continue
      }
      if (!isPlain(doc.items)) continue
      const items: Json = {}
      for (const [id, v] of Object.entries(doc.items)) {
        if (v === null) continue
        if (!/^[\w.~:@+-]{1,120}$/.test(id)) continue
        items[id] = v
        count++
      }
      this.patch(docId, { items })
    }
    return { ok: true, count }
  }
}

type ItemOf<K extends ListDoc> = K extends 'accounts'
  ? Account
  : K extends 'categories'
    ? Category
    : K extends 'budgets'
      ? Budget
      : K extends 'goals'
        ? Goal
        : K extends 'recurring'
          ? Recurring
          : K extends 'businesses'
            ? Business
            : K extends 'clients'
              ? Client
              : K extends 'receivables'
                ? Receivable
                : Rule

/** An item as it is written: that a charge was only worked out is not something to save. */
function saved(item: unknown): unknown {
  if (!isPlain(item) || !item.virtual) return item
  const out = { ...item }
  delete out.virtual
  return out
}

function decodeObj<T>(id: string, v: unknown): T | null {
  if (!isPlain(v)) return null
  return { ...stripNulls(v), id } as T
}
function decodeBudget(id: string, v: unknown): Budget | null {
  if (!isPlain(v)) return null
  const b = stripNulls(v)
  return { categoryId: id, amount: Number(b.amount) || 0, overrides: isPlain(b.overrides) ? (b.overrides as Record<string, number>) : undefined, rollover: !!b.rollover }
}
function decodeGoal(id: string, v: unknown): Goal | null {
  if (!isPlain(v)) return null
  const g = stripNulls(v) as unknown as Goal
  const out: Goal = { ...g, id, contributions: Array.isArray(g.contributions) ? g.contributions.filter(isEntry) : [] }
  keepDropped(out)
  return out
}
/** A payment or a contribution that can be added up. */
const isEntry = (x: unknown): boolean => isPlain(x) && typeof x.id === 'string' && Number.isFinite(x.amount) && isISODate(x.date)
function keepDropped(o: { dropped?: string[] }) {
  if (o.dropped === undefined) return
  const ids = Array.isArray(o.dropped) ? o.dropped.filter((x): x is string => typeof x === 'string') : []
  if (ids.length) o.dropped = ids
  else delete o.dropped
}
function decodeReceivable(id: string, v: unknown): Receivable | null {
  if (!isPlain(v)) return null
  const r = stripNulls(v) as unknown as Receivable
  if (typeof r.person !== 'string' || !Number.isFinite(r.amount) || !isISODate(r.date)) return null
  const out: Receivable = {
    ...r,
    id,
    kind: r.kind === 'loan' ? 'loan' : 'sale',
    concept: typeof r.concept === 'string' ? r.concept : '',
    payments: Array.isArray(r.payments) ? r.payments.filter(isEntry) : [],
  }
  if (out.due !== undefined && !isISODate(out.due)) delete out.due
  if (out.closedAt !== undefined && !isISODate(out.closedAt)) delete out.closedAt
  if (out.fee !== undefined && !(isPlain(out.fee) && Number.isFinite(out.fee.cents) && typeof out.fee.currency === 'string')) delete out.fee
  delete out.virtual
  keepDropped(out)
  return out
}
function decodeClient(id: string, v: unknown): Client | null {
  if (!isPlain(v)) return null
  const c = stripNulls(v) as unknown as Client
  if (typeof c.name !== 'string' || !Number.isFinite(c.amount) || !isISODate(c.since)) return null
  const day = Math.round(Number(c.day))
  const out: Client = {
    ...c,
    id,
    concept: typeof c.concept === 'string' ? c.concept : '',
    freq: isFeeFreq(c.freq) ? c.freq : 'monthly',
    day: day >= 1 && day <= 31 ? day : parseISO(c.since).getDate(),
    active: c.active !== false,
  }
  if (!(Number(c.graceDays) > 0)) delete out.graceDays
  return out
}

/**
 * One item changed here and on another device before they synced: the value this device keeps. The other's, with
 * the fields changed here on top (`fields`; all of them, if it is not given). Of a debt's payments and a goal's
 * contributions, those of both sides are kept.
 */
export function mergeItem(docId: string, id: string, remote: unknown, own: unknown, fields?: Iterable<string>): unknown {
  let local = own
  if (fields && isPlain(remote) && isPlain(own)) {
    const mine: Json = { ...remote }
    for (const f of fields) {
      if (own[f] === undefined) delete mine[f]
      else mine[f] = own[f]
    }
    local = mine
  }
  const both = <T,>(decode: (id: string, v: unknown) => T | null, merge: (remote: T, local: T) => T): unknown => {
    const r = decode(id, remote)
    const l = decode(id, local)
    return r && l ? (JSON.parse(JSON.stringify(merge(r, l))) as unknown) : local
  }
  if (docId === 'receivables') return both(decodeReceivable, mergeOwed)
  if (docId === 'goals') return both(decodeGoal, mergeGoal)
  return local
}
function decodeRecurring(id: string, v: unknown): Recurring | null {
  if (!isPlain(v)) return null
  const r = stripNulls(v) as unknown as Recurring
  return { ...r, id, history: Array.isArray(r.history) ? r.history.filter(isPlain) : [], active: r.active !== false, remindDays: r.remindDays ?? 2 }
}
function decodeSettings(v: Json): Settings {
  const s = stripNulls(v) as unknown as Settings
  return {
    ...s,
    v: 1,
    rates: isPlain(s.rates) ? s.rates : {},
    split: Object.assign({ needs: 50, wants: 30, savings: 20 }, isPlain(s.split) ? s.split : {}),
    startDay: Math.min(28, Math.max(1, Number(s.startDay) || 1)),
    buffer: Number(s.buffer) || 0,
    method: s.method ?? 'flex',
    theme: s.theme ?? 'dark',
    ai: s.ai !== false,
  }
}

let starter: Category[] | null = null
const starterCategories = () => (starter ??= defaultCategories())

export const store = new Store()

export function useData(): AppData {
  return useSyncExternalStore(store.subscribe, store.getData)
}
export function useStatus(): SyncStatus {
  return useSyncExternalStore(store.subscribe, store.getStatus)
}
export function useSettings(): Settings {
  const d = useData()
  return d.settings ?? FALLBACK_SETTINGS
}
const FALLBACK_SETTINGS: Settings = {
  v: 1,
  baseCurrency: 'DOP',
  locale: 'es-DO',
  rates: {},
  method: 'flex',
  startDay: 1,
  theme: 'dark',
  onboarded: false,
  buffer: 0,
  split: { needs: 50, wants: 30, savings: 20 },
  ai: true,
  createdAt: 0,
}
