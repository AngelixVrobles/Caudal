import { useSyncExternalStore } from 'react'
import { store, type DocJson } from '../data/store'
import { WEB } from '../app/target'

// Device sync for the web app: what must run from the first moment (the code, the record of
// unsent changes, the status the screens show). The encryption and the network live in
// ../data/syncEngine, loaded only once sync is on.

// --- the sync code ---------------------------------------------------------------------------------
// 20 characters of Crockford base32 (100 random bits), shown as XXXXX-XXXXX-XXXXX-XXXXX.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const CODE_LENGTH = 20

/** The code as typed (any case, spaces or dashes; O read as 0, I and L as 1), or null when it cannot be one. */
export function normalizeCode(input: string): string | null {
  const s = input
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^0-9A-Z]/g, '')
  if (s.length !== CODE_LENGTH) return null
  for (const c of s) if (!ALPHABET.includes(c)) return null
  return s
}

export const formatCode = (code: string) => code.match(/.{1,5}/g)?.join('-') ?? code

export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, (b) => ALPHABET[b & 31]).join('')
}

// --- what this device has not sent yet ---------------------------------------------------------------
// Each document lists the paths changed here since its last upload, with the order of the change: "theme" (a field
// of the document), "items" (a whole list), "items/<id>" (an item that is new, deleted or not made of fields) and
// "fields/<field>/<id>" (one field of an item that was already there). An upload sends the device's own copy; a copy
// from another device is merged by keeping this device's value at those paths, so two devices can change different
// things of the same item and neither change is lost.

export interface SyncSaved {
  v: 1
  code: string
  /** Version of each document this device last merged, by document id. */
  vs: Record<string, number>
  dirty: Record<string, Record<string, number>>
  seq: number
  last: number | null
}

const LS_KEY = 'caudal:sync:v1'
const isPlain = (v: unknown): v is DocJson => !!v && typeof v === 'object' && !Array.isArray(v)

let saved: SyncSaved | null = null
let onDirty: (() => void) | null = null

export const syncSaved = () => saved
export const setOnDirty = (f: (() => void) | null) => {
  onDirty = f
}

function loadSaved(): SyncSaved | null {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as SyncSaved
    if (s?.v !== 1 || !normalizeCode(s.code ?? '') || !isPlain(s.vs) || !isPlain(s.dirty)) return null
    return { v: 1, code: s.code, vs: s.vs, dirty: s.dirty, seq: Number(s.seq) || 0, last: typeof s.last === 'number' ? s.last : null }
  } catch {
    return null
  }
}

/** Written at once on every change: a page closed a second later must not lose what is still to send. */
export function writeSaved() {
  try {
    if (saved) localStorage.setItem(LS_KEY, JSON.stringify(saved))
    else localStorage.removeItem(LS_KEY)
  } catch {
    /* storage full: the data itself is saved by the store, which reports it */
  }
}

/** Turns sync on (with its record) or off on this device. */
export function setSaved(s: SyncSaved | null) {
  saved = s
  store.onLocalPatch = s ? markDirty : null
  writeSaved()
}

/** Notes the paths a change made here touched. `before` is the document as it was, to tell which fields are new. */
export function markDirty(docId: string, patch: DocJson, before?: DocJson) {
  if (!saved) return
  const seq = ++saved.seq
  const d = (saved.dirty[docId] ??= {})
  const had = isPlain(before?.items) ? before.items : {}
  for (const k of Object.keys(patch)) {
    const v = patch[k]
    if (k !== 'items' || !isPlain(v)) {
      d[k] = seq
      continue
    }
    for (const id of Object.keys(v)) {
      const [was, now] = [had[id], v[id]]
      if (!isPlain(was) || !isPlain(now) || d[`items/${id}`]) d[`items/${id}`] = seq
      else for (const f of Object.keys(now)) if (JSON.stringify(was[f]) !== JSON.stringify(now[f])) d[`fields/${f}/${id}`] = seq
    }
  }
  writeSaved()
  if (!info.pending) setSyncInfo({ pending: true })
  onDirty?.()
}

/** Everything a document holds on this device counts as unsent. */
export function markAllPaths(docId: string) {
  const doc = store.localDoc(docId)
  if (doc && Object.keys(doc).length) markDirty(docId, doc)
}

export const hasDirty = () => !!saved && Object.values(saved.dirty).some((d) => Object.keys(d).length > 0)

// --- status, for the screens ------------------------------------------------------------------------

export type SyncPhase = 'off' | 'starting' | 'syncing' | 'idle' | 'offline' | 'error'
export type SyncAvailability = 'unknown' | 'checking' | 'yes' | 'no_server' | 'no_db' | 'db_partial' | 'offline'
export interface SyncInfo {
  phase: SyncPhase
  last: number | null
  /** Why the last attempt failed, or why sync stopped ("gone": deleted from another device). */
  error: string | null
  pending: boolean
  available: SyncAvailability
}

let info: SyncInfo = { phase: 'off', last: null, error: null, pending: false, available: 'unknown' }
const subs = new Set<() => void>()

export const syncInfo = () => info

export function setSyncInfo(p: Partial<SyncInfo>) {
  info = { ...info, ...p }
  for (const f of subs) f()
}

export function useSync(): SyncInfo {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => info,
  )
}

export const syncActive = () => !!saved
/** The code of the copy this device syncs with, to show it for another device. */
export const getCode = () => saved?.code ?? null

// --- start and actions --------------------------------------------------------------------------------

const engine = () => import('../data/syncEngine')

/** Hooks sync into the store before anything can change, then starts it if this device has it on. */
export function initSync() {
  if (!WEB) return
  saved = loadSaved()
  if (!saved) return
  store.onLocalPatch = markDirty
  setSyncInfo({ phase: 'starting', last: saved.last, pending: hasDirty() })
  void engine().then(
    (e) => e.start(),
    () => setSyncInfo({ phase: 'error', error: 'unsupported' }),
  )
}

/** Whether this address has a sync server with its database. Checked once per visit unless asked again. */
export async function checkAvailable(force = false): Promise<SyncAvailability> {
  if (!WEB) return 'no_server'
  if (!force && (info.available === 'yes' || info.available === 'no_server' || info.available === 'no_db' || info.available === 'db_partial')) return info.available
  setSyncInfo({ available: 'checking' })
  const a = await (await engine()).available()
  setSyncInfo({ available: a })
  if (a === 'offline' && !waitingOnline) {
    waitingOnline = true
    window.addEventListener(
      'online',
      () => {
        waitingOnline = false
        void checkAvailable(true)
      },
      { once: true },
    )
  }
  return a
}
let waitingOnline = false

export type SyncResult = { ok: true; code?: string } | { ok: false; error: string }

const failure = (e: unknown): SyncResult => ({ ok: false, error: e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : 'unknown' })

/** Starts a new synced copy with this device's data and returns its code. */
export async function enableSync(): Promise<SyncResult> {
  try {
    return { ok: true, code: await (await engine()).enable() }
  } catch (e) {
    return failure(e)
  }
}

/** Joins the copy another device started. keep: merge this device's data into it, instead of replacing it. */
export async function joinSync(code: string, keep: boolean): Promise<SyncResult> {
  const c = normalizeCode(code)
  if (!c) return { ok: false, error: 'bad_code' }
  try {
    const r = await (await engine()).join(c, keep)
    return r === 'ok' ? { ok: true } : { ok: false, error: r }
  } catch (e) {
    return failure(e)
  }
}

export async function syncNow() {
  if (saved) await (await engine()).syncNow()
}

/** This device stops syncing and keeps its own copy; the others go on. */
export async function leaveSync() {
  if (saved) (await engine()).leave()
}

/** Deletes the copy on the server. Every device keeps its own data and stops syncing. */
export async function destroySync(): Promise<SyncResult> {
  try {
    await (await engine()).destroy()
    return { ok: true }
  } catch (e) {
    return failure(e)
  }
}
