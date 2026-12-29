import { mergeItem, store, type DocJson } from './store'
import {
  hasDirty, markAllPaths, markDirty, newCode, setOnDirty, setSaved, setSyncInfo, syncInfo, syncSaved, writeSaved, type SyncAvailability, type SyncSaved,
} from '../features/sync'

// Device sync, web app only: end-to-end encryption and the trips to the sync server (/api/sync).
//
// From the sync code, on the device (HKDF-SHA-256):
//   "auth" → the token the server knows the copy by (it stores a hash of it, never the code)
//   "enc"  → the AES-256-GCM key every document is encrypted with, which never leaves the device
//   "id"   → an HMAC key that gives documents opaque names, so the server cannot tell which months exist
// Each upload is checked against the version the device last saw; when another device got there
// first, the newer copy comes back, this device's unsent changes go on top of it, and it tries again.

type Json = DocJson
type Opened = { docId: string; v: number; doc: Json }
type PullReply = { vs: Record<string, number>; docs: Record<string, { v: number; d: string }>; more?: boolean }
type PushResult = { v: number; d?: string; conflict?: boolean; error?: string }
type PushReply = { results: Record<string, PushResult> }
interface Keys {
  token: string
  enc: CryptoKey
  id: CryptoKey
}

const TE = new TextEncoder()
const TD = new TextDecoder()
const SALT = TE.encode('caudal-sync-v1')
const POLL_MS = 30_000
const PUSH_BATCH = 800_000
const MAX_DOC = 880_000

class SyncFail extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

const isPlain = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

// --- keys and encryption ---------------------------------------------------------------------------

let keys: Keys | null = null
const sids = new Map<string, string>()

async function derive(code: string): Promise<Keys> {
  if (!crypto?.subtle) throw new SyncFail('unsupported')
  const ikm = await crypto.subtle.importKey('raw', TE.encode(code), 'HKDF', false, ['deriveBits', 'deriveKey'])
  const params = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: SALT, info: TE.encode(info) })
  const token = hex(new Uint8Array(await crypto.subtle.deriveBits(params('auth'), ikm, 256)))
  const enc = await crypto.subtle.deriveKey(params('enc'), ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const id = await crypto.subtle.deriveKey(params('id'), ikm, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign'])
  return { token, enc, id }
}

async function setup(code: string) {
  keys = await derive(code)
  sids.clear()
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

/** The document's name on the server: 32 hex characters that only devices with the code can link to it. */
async function sidOf(docId: string): Promise<string> {
  const hit = sids.get(docId)
  if (hit) return hit
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', keys!.id, TE.encode(docId)))
  const sid = hex(mac).slice(0, 32)
  sids.set(docId, sid)
  return sid
}

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function unb64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function zip(bytes: Uint8Array<ArrayBuffer>, how: 'compress' | 'expand'): Promise<Uint8Array<ArrayBuffer>> {
  const t = how === 'compress' ? new CompressionStream('gzip') : new DecompressionStream('gzip')
  const out = new Blob([bytes]).stream().pipeThrough(t as unknown as TransformStream<Uint8Array, Uint8Array>)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

const canZip = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function'

/** The document, compressed and encrypted, bound to its name and to the version it will have. */
async function seal(docId: string, sid: string, version: number, doc: Json): Promise<string> {
  let plain: Uint8Array<ArrayBuffer> = TE.encode(JSON.stringify({ id: docId, doc }))
  const zipped = canZip
  if (zipped) plain = await zip(plain, 'compress')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: TE.encode(`caudal|${sid}|${version}`) }, keys!.enc, plain))
  const out = new Uint8Array(2 + iv.length + ct.length)
  out[0] = 1
  out[1] = zipped ? 1 : 0
  out.set(iv, 2)
  out.set(ct, 2 + iv.length)
  return b64url(out)
}

async function open(sid: string, version: number, data: string): Promise<Opened> {
  const bytes = unb64url(data)
  if (bytes[0] !== 1 || bytes.length < 2 + 12 + 16) throw new SyncFail('damaged')
  let plain: Uint8Array<ArrayBuffer>
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(2, 14), additionalData: TE.encode(`caudal|${sid}|${version}`) }, keys!.enc, bytes.subarray(14)),
    )
  } catch {
    throw new SyncFail('damaged')
  }
  if (bytes[1] === 1) {
    if (!canZip) throw new SyncFail('unsupported')
    plain = await zip(plain, 'expand')
  }
  const o = JSON.parse(TD.decode(plain)) as { id?: unknown; doc?: unknown }
  if (typeof o.id !== 'string' || !isPlain(o.doc) || (await sidOf(o.id)) !== sid) throw new SyncFail('damaged')
  return { docId: o.id, v: version, doc: o.doc }
}

// --- the server ------------------------------------------------------------------------------------

const endpoint = () => new URL('api/sync', location.href.split('#')[0]).toString()

async function call<T>(body: object): Promise<T> {
  let res: Response
  try {
    res = await fetch(endpoint(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${keys!.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    })
  } catch {
    throw new SyncFail(navigator.onLine === false ? 'offline' : 'unreachable')
  }
  type Reply = { ok?: boolean; error?: string } & T
  let data: Reply | null = null
  try {
    data = (await res.json()) as Reply
  } catch {
    data = null
  }
  if (res.ok && data?.ok) return data
  throw new SyncFail(data?.error ?? (res.status === 404 || res.status === 405 ? 'no_server' : 'server'))
}

export async function available(): Promise<SyncAvailability> {
  // Offline, the answer is known without a request that can only fail.
  if (isOffline()) return 'offline'
  try {
    const res = await fetch(endpoint(), { cache: 'no-store' })
    const body = (await res.json().catch(() => null)) as { ok?: boolean; configured?: boolean; partial?: boolean; error?: string } | null
    if (res.ok && body?.ok) return body.configured ? 'yes' : body.partial ? 'db_partial' : 'no_db'
    return 'no_server'
  } catch {
    return isOffline() ? 'offline' : 'no_server'
  }
}
const isOffline = () => navigator.onLine === false

// --- merging ---------------------------------------------------------------------------------------

/** The other device's copy, with what this device has not sent yet on top (see markDirty for the paths). */
function rebase(docId: string, remote: Json, dirty: Record<string, number>, local: Json | undefined): Json {
  const out: Json = { ...remote }
  // The items changed here: which of their fields, or all of it.
  const changed = new Map<string, Set<string> | 'all'>()
  for (const path of Object.keys(dirty)) {
    const [kind, ...rest] = path.split('/')
    if (!rest.length) {
      const v = local?.[path]
      if (v === undefined) delete out[path]
      else out[path] = v
    } else if (kind === 'fields') {
      const id = rest.slice(1).join('/')
      const fields = changed.get(id) ?? new Set<string>()
      if (fields !== 'all') changed.set(id, fields.add(rest[0]))
    } else changed.set(rest.join('/'), 'all')
  }
  if (changed.size) {
    const items: Json = isPlain(out.items) ? { ...out.items } : {}
    const own: Json = isPlain(local?.items) ? local.items : {}
    for (const [id, fields] of changed) {
      if (own[id] === undefined) delete items[id]
      else items[id] = mergeItem(docId, id, items[id], own[id], fields === 'all' ? undefined : fields)
    }
    out.items = items
  }
  return out
}

/** Takes copies from the server into this device in one step, so no edit can fall in between. */
function merge(s: SyncSaved, list: Opened[]) {
  if (!list.length) return
  const changes = new Map<string, Json | null>()
  for (const { docId, v, doc } of list) {
    const dirty = s.dirty[docId]
    changes.set(docId, dirty && Object.keys(dirty).length ? rebase(docId, doc, dirty, store.localDoc(docId)) : doc)
    s.vs[docId] = v
  }
  store.applyRemote(changes)
  writeSaved()
}

let damaged = 0

async function openAll(docs: PullReply['docs'] | undefined): Promise<Opened[]> {
  const out: Opened[] = []
  for (const [sid, { v, d }] of Object.entries(docs ?? {})) {
    try {
      out.push(await open(sid, v, d))
    } catch {
      damaged++
    }
  }
  return out
}

// --- one round: bring what changed elsewhere, then send what changed here ---------------------------------

async function pull(s: SyncSaved) {
  for (let page = 0; page < 50; page++) {
    const have: Record<string, number> = {}
    for (const [docId, v] of Object.entries(s.vs)) have[await sidOf(docId)] = v
    const r = await call<PullReply>({ op: 'pull', have })
    merge(s, await openAll(r.docs))
    if (!r.more) return
  }
}

async function push(s: SyncSaved) {
  for (let round = 0; round < 8; round++) {
    const ids = Object.keys(s.dirty).filter((id) => Object.keys(s.dirty[id]).length)
    if (!ids.length) return
    const sentSeq = s.seq
    const docs: Record<string, { base: number; d: string }> = {}
    const sent = new Map<string, string>()
    let size = 0
    for (const docId of ids) {
      const sid = await sidOf(docId)
      const base = s.vs[docId] ?? 0
      const d = await seal(docId, sid, base + 1, store.localDoc(docId) ?? {})
      if (d.length > MAX_DOC) throw new SyncFail('too_large')
      if (size && size + d.length > PUSH_BATCH) break
      docs[sid] = { base, d }
      sent.set(sid, docId)
      size += d.length
    }
    const r = await call<PushReply>({ op: 'push', docs })
    const conflicts: { sid: string; docId: string; v: number; d: string }[] = []
    for (const [sid, res] of Object.entries(r.results ?? {})) {
      const docId = sent.get(sid)
      if (!docId) continue
      if (res.error) throw new SyncFail(res.error)
      if (res.conflict) {
        conflicts.push({ sid, docId, v: res.v, d: res.d ?? '' })
        continue
      }
      s.vs[docId] = res.v
      const dirty = s.dirty[docId]
      if (!dirty) continue
      // A path changed again while this upload travelled stays to send.
      for (const p of Object.keys(dirty)) if (dirty[p] <= sentSeq) delete dirty[p]
      if (!Object.keys(dirty).length) delete s.dirty[docId]
    }
    writeSaved()
    const opened: Opened[] = []
    for (const c of conflicts) {
      if (!c.d) {
        // The server lost its copy: this device sends all of its own.
        s.vs[c.docId] = c.v
        markAllPaths(c.docId)
        continue
      }
      try {
        opened.push(await open(c.sid, c.v, c.d))
      } catch {
        damaged++
      }
    }
    merge(s, opened)
  }
}

let failures = 0

async function cycle() {
  const s = syncSaved()
  if (!s || !keys) return
  // A routine check with nothing to send stays quiet: the status only moves when something does.
  if (syncInfo().phase !== 'idle' || hasDirty()) setSyncInfo({ phase: 'syncing' })
  damaged = 0
  try {
    await pull(s)
    await push(s)
    s.last = Date.now()
    writeSaved()
    failures = 0
    setSyncInfo({ phase: damaged ? 'error' : 'idle', last: s.last, error: damaged ? 'damaged' : null, pending: hasDirty() })
  } catch (e) {
    const code = e instanceof SyncFail ? e.code : 'unknown'
    if (code === 'gone') {
      // Deleted from another device: this one keeps its data and stops.
      leave()
      setSyncInfo({ error: 'gone' })
      return
    }
    failures++
    setSyncInfo({ phase: code === 'offline' ? 'offline' : 'error', error: code, pending: hasDirty() })
    // Problems only a person can fix wait for them; the rest retries on its own, further apart each time.
    if (!['not_configured', 'no_server', 'unauthorized', 'unsupported', 'full', 'too_large'].includes(code)) {
      kick(Math.min(300_000, 4_000 * 2 ** Math.min(failures, 7)))
    }
  }
}

// --- when to run ---------------------------------------------------------------------------------------

let timer = 0
let timerAt = 0
let running: Promise<void> | null = null
let again = false
let poll = 0

function kick(delay: number) {
  if (!keys || !syncSaved()) return
  const at = Date.now() + delay
  if (timer && timerAt <= at) return
  window.clearTimeout(timer)
  timerAt = at
  timer = window.setTimeout(() => {
    timer = 0
    void run()
  }, delay)
}

function run(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = cycle().finally(() => {
    running = null
    if (again) {
      again = false
      kick(0)
    }
  })
  return running
}

const onVisible = () => {
  // Back on screen: bring what changed elsewhere. Leaving it: send what is pending now.
  if (document.visibilityState === 'visible' || hasDirty()) kick(0)
}
const onOnline = () => kick(0)

function attach() {
  setOnDirty(() => kick(1200))
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onOnline)
  window.clearInterval(poll)
  poll = window.setInterval(() => {
    if (document.visibilityState === 'visible') kick(0)
  }, POLL_MS)
}

function detach() {
  setOnDirty(null)
  document.removeEventListener('visibilitychange', onVisible)
  window.removeEventListener('online', onOnline)
  window.clearInterval(poll)
  window.clearTimeout(timer)
  timer = 0
}

// --- actions -------------------------------------------------------------------------------------------

/** The store reads this device's copy first: sync never merges into a store that has not loaded. */
function storeReady(): Promise<void> {
  if (store.status.mode !== 'starting') return Promise.resolve()
  return new Promise((resolve) => {
    const off = store.subscribe(() => {
      if (store.status.mode === 'starting') return
      off()
      resolve()
    })
  })
}

export async function start() {
  const s = syncSaved()
  if (!s) return
  await storeReady()
  try {
    await setup(s.code)
  } catch (e) {
    setSyncInfo({ phase: 'error', error: e instanceof SyncFail ? e.code : 'unsupported' })
    return
  }
  attach()
  kick(0)
}

export async function enable(): Promise<string> {
  await storeReady()
  const code = newCode()
  await setup(code)
  setSaved({ v: 1, code, vs: {}, dirty: {}, seq: 0, last: null })
  for (const id of store.localDocIds()) markAllPaths(id)
  setSyncInfo({ phase: 'starting', last: null, error: null, pending: hasDirty() })
  attach()
  await run()
  return code
}

export async function join(code: string, keep: boolean): Promise<'ok' | 'empty'> {
  await storeReady()
  await setup(code)
  const all: Opened[] = []
  const have: Record<string, number> = {}
  damaged = 0
  try {
    for (let page = 0; page < 50; page++) {
      const r = await call<PullReply>({ op: 'pull', have })
      for (const o of await openAll(r.docs)) {
        all.push(o)
        have[await sidOf(o.docId)] = o.v
      }
      if (!r.more) break
    }
  } catch (e) {
    keys = null
    throw e
  }
  if (!all.length) {
    keys = null
    if (damaged) throw new SyncFail('damaged')
    return 'empty'
  }
  const s: SyncSaved = { v: 1, code, vs: {}, dirty: {}, seq: 0, last: null }
  setSaved(s)
  if (keep) {
    // This device's movements and lists join the others. Where both hold the same item (a starter
    // category, its budget) or both have settings, the synced copy stays as it is.
    const remote = new Map(all.map((o) => [o.docId, o.doc]))
    for (const id of store.localDocIds()) {
      const r = remote.get(id)
      if (!r) {
        markAllPaths(id)
        continue
      }
      if (id === 'settings') continue
      const local = store.localDoc(id)
      const mine = isPlain(local?.items) ? (local.items as Json) : {}
      const theirs = isPlain(r.items) ? (r.items as Json) : {}
      const add: Json = {}
      for (const k of Object.keys(mine)) if (!(k in theirs)) add[k] = mine[k]
      if (Object.keys(add).length) markDirty(id, { items: add })
    }
  } else {
    store.applyRemote(new Map(store.localDocIds().map((id) => [id, null])))
  }
  merge(s, all)
  setSyncInfo({ phase: 'starting', error: null, pending: hasDirty() })
  attach()
  await run()
  return 'ok'
}

export async function syncNow() {
  failures = 0
  window.clearTimeout(timer)
  timer = 0
  // Asked for by the person: the status shows the work, even with nothing to send.
  setSyncInfo({ phase: 'syncing' })
  await run()
}

export function leave() {
  detach()
  setSaved(null)
  keys = null
  sids.clear()
  setSyncInfo({ phase: 'off', last: null, error: null, pending: false })
}

export async function destroy() {
  if (!keys) throw new SyncFail('unknown')
  await call({ op: 'destroy' })
  leave()
}
