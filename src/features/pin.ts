import { useSyncExternalStore } from 'react'

// A convenience lock for this device. The PIN never leaves the browser and is never
// written to the database: only a salted PBKDF2 hash is kept in localStorage.

const KEY = 'caudal:v1:pin'
const FAILS = 'caudal:v1:pin-fails'
const ITER = 210_000

interface Stored {
  s: string
  h: string
  i: number
  l: number
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export const pinSupported = () => typeof crypto !== 'undefined' && !!crypto.subtle && typeof localStorage !== 'undefined'

function read(): Stored | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null
    return v && typeof v.s === 'string' && typeof v.h === 'string' ? v : null
  } catch {
    return null
  }
}

async function derive(pin: string, salt: Uint8Array, iter: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, key, 256)
  return b64(new Uint8Array(bits))
}

export const hasPin = () => !!read()
export const pinLength = () => read()?.l ?? 4

export async function setPin(pin: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const h = await derive(pin, salt, ITER)
  localStorage.setItem(KEY, JSON.stringify({ s: b64(salt), h, i: ITER, l: pin.length } satisfies Stored))
  localStorage.removeItem(FAILS)
  bumpPin()
}

export function clearPin() {
  try {
    localStorage.removeItem(KEY)
    localStorage.removeItem(FAILS)
  } catch {
    /* ignore */
  }
  setLocked(false)
  bumpPin()
}

/** Seconds to wait before the next try (after 5 wrong PINs: 30 s, doubling). */
export function waitSeconds(): number {
  try {
    const f = JSON.parse(localStorage.getItem(FAILS) ?? 'null') as { n: number; until: number } | null
    return f ? Math.max(0, Math.ceil((f.until - Date.now()) / 1000)) : 0
  } catch {
    return 0
  }
}

export async function checkPin(pin: string): Promise<boolean> {
  const st = read()
  if (!st) return true
  const h = await derive(pin, unb64(st.s), st.i)
  let same = h.length === st.h.length
  for (let i = 0; i < h.length; i++) same = same && h.charCodeAt(i) === st.h.charCodeAt(i)
  try {
    if (same) localStorage.removeItem(FAILS)
    else {
      const f = (JSON.parse(localStorage.getItem(FAILS) ?? 'null') as { n: number; until: number } | null) ?? { n: 0, until: 0 }
      const n = f.n + 1
      const until = n >= 5 ? Date.now() + 30_000 * 2 ** Math.min(5, n - 5) : 0
      localStorage.setItem(FAILS, JSON.stringify({ n, until }))
    }
  } catch {
    /* ignore */
  }
  return same
}

// --- lock state ------------------------------------------------------------------------

let locked = hasPin()
const subs = new Set<() => void>()
function setLocked(v: boolean) {
  if (v === locked) return
  locked = v
  for (const f of subs) f()
}
export const lockNow = () => hasPin() && setLocked(true)
export const unlock = () => setLocked(false)

// Whether a PIN is set, for controls that appear only then.
let pinOn = hasPin()
const pinSubs = new Set<() => void>()
function bumpPin() {
  pinOn = hasPin()
  for (const f of pinSubs) f()
}
export function usePinOn(): boolean {
  return useSyncExternalStore(
    (f) => {
      pinSubs.add(f)
      return () => pinSubs.delete(f)
    },
    () => pinOn,
  )
}

export function useLocked(): boolean {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => locked,
  )
}

let hiddenAt = 0
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') hiddenAt = Date.now()
  else if (hiddenAt && Date.now() - hiddenAt > 60_000) lockNow()
})
