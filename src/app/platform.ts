// Thin, typed access to the claude.* capability namespaces Caudal uses.
// Every namespace may be null: the page must keep working without it.

export interface SnapshotMeta {
  fromCache: boolean
  hasPendingWrites: boolean
}
export interface DocSnap {
  id: string
  exists: boolean
  data(): Record<string, unknown> | undefined
  metadata: SnapshotMeta
}
export interface QuerySnap {
  docs: DocSnap[]
  size: number
  empty: boolean
  metadata: SnapshotMeta
}
export interface DbError {
  code: string
  message: string
}
export interface DocRef {
  id: string
  path: string
  get(): Promise<DocSnap>
  set(data: Record<string, unknown>): Promise<void>
  update(data: Record<string, unknown>): Promise<void>
  delete(): Promise<void>
  onSnapshot(next: (s: DocSnap) => void, error?: (e: DbError) => void): () => void
}
export interface CollRef {
  path: string
  doc(id?: string): DocRef
  get(): Promise<QuerySnap>
  onSnapshot(next: (s: QuerySnap) => void, error?: (e: DbError) => void): () => void
}
export interface DB {
  doc(path: string): DocRef
  collection(path: string): CollRef
}
export interface UserCap {
  id(): Promise<string | null>
  isOwner(): Promise<boolean>
}

export type ChatTurn = { role: 'user' | 'assistant'; content: string }
export interface SampleTool {
  name: string
  description: string
  inputSchema?: { type: 'object'; properties?: Record<string, unknown>; required?: string[] }
  execute(input: { [k: string]: unknown }, ctx: { signal: AbortSignal }): unknown
}
export interface SampleOptions {
  onText?: (u: { text: string; delta: string }) => void
  signal?: AbortSignal
  tools?: SampleTool[]
  images?: Blob | Blob[]
  modelTier?: 'quick' | 'default' | 'complex'
  cache?: boolean | { gcTime?: number; refresh?: boolean }
  /** JSON Schema the reply must follow (web app only: the API enforces it). */
  schema?: Record<string, unknown>
}
export interface SampleLimits {
  maxPromptBytes: number
  images?: { maxCount: number; maxInputBytes: number; mediaTypes: string[] }
  tools?: { maxCount: number }
}
export interface SampleFn {
  (input: string | ChatTurn[], opts?: SampleOptions): Promise<{ text: string; truncated: boolean }>
  json<T = unknown>(input: string | ChatTurn[], opts?: SampleOptions): Promise<T>
  limits(): Promise<SampleLimits>
}
export interface SampleError {
  code: string
  message: string
  text?: string
  reason?: string
}

export interface Dictation {
  start(): Promise<unknown>
  stop(): Promise<unknown>
  onPartial(cb: (e: { text: string }) => void): unknown
  onFinal(cb: (e: { text: string }) => void): unknown
  onState(cb: (e: { state: string; reason?: string }) => void): unknown
}

export interface Downloads {
  save(req: { filename: string; data: string | Blob | ArrayBuffer }): Promise<{ status: 'saved' | 'delivered' }>
}

export type PermissionState = 'granted' | 'prompt' | 'denied' | 'unavailable'
export interface Desktop {
  install: {
    state(): Promise<'available' | 'installed' | 'unavailable'>
    request(): Promise<'installed' | 'cancelled' | 'unavailable' | 'failed'>
    open?(): Promise<'opened' | 'cancelled' | 'unavailable' | 'failed'>
  }
  permissions?: {
    state(name: 'notifications' | 'menu-bar'): Promise<PermissionState>
    request(names?: ('notifications' | 'menu-bar')[]): Promise<Record<string, PermissionState>>
  }
  app?: { dock: { setIcon(url: string): Promise<unknown>; setBadge(text: string): Promise<boolean> } }
  notification?: { show(o: { body: string }): Promise<void> }
  tray?: { set(o: { title?: string; icon?: string; toolTip?: string; click?: () => void }): Promise<boolean>; remove(): Promise<void> }
  window?: { show(): Promise<void> }
}

type ClaudeGlobal = { use(name: string): Promise<unknown> }

const cache = new Map<string, Promise<unknown>>()

/** Resolve a capability namespace, or null where this view cannot run it. */
export function use<T>(name: string): Promise<T | null> {
  const hit = cache.get(name)
  if (hit) return hit as Promise<T | null>
  const c = (window as unknown as { claude?: ClaudeGlobal }).claude
  const p: Promise<T | null> =
    c && typeof c.use === 'function'
      ? c.use(name).then(
          (v) => (v ?? null) as T | null,
          () => null,
        )
      : Promise.resolve(null)
  cache.set(name, p)
  return p
}

export const hasRuntime = () =>
  typeof (window as unknown as { claude?: ClaudeGlobal }).claude?.use === 'function'

export function errCode(e: unknown): string {
  if (e && typeof e === 'object' && 'code' in e) return String((e as { code: unknown }).code)
  return 'unknown'
}
