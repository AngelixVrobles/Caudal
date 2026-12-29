// The windows that are open, in order. Only the last one is in view: the ones under it wait hidden, with what was
// typed in them, and come back when it closes. On the web each open window also has its own entry in the browser's
// history, so Back (a phone's button or swipe) closes the top window instead of changing the screen behind it.
import { useSyncExternalStore } from 'react'
import { WEB } from './target'

export interface Layer {
  id: string
  title: string
  el: HTMLDialogElement
  /** What the person asks for with Back: the window may close, or ask first. */
  leave: () => void
}

let layers: readonly Layer[] = []
const subs = new Set<() => void>()

function set(next: readonly Layer[]) {
  const top = next[next.length - 1]
  for (const l of next) {
    if (l !== top) l.el.dataset.layer = 'under'
    else if (l.el.dataset.layer === 'under') l.el.dataset.layer = 'back'
  }
  layers = next
  for (const f of subs) f()
  settleSoon()
}

export const topLayer = (): Layer | undefined => layers[layers.length - 1]

export function openLayer(l: Layer) {
  set([...layers.filter((x) => x.id !== l.id), l])
}
export function closeLayer(id: string) {
  if (layers.some((l) => l.id === id)) set(layers.filter((l) => l.id !== id))
}
export function titleLayer(id: string, title: string) {
  if (layers.some((l) => l.id === id && l.title !== title)) set(layers.map((l) => (l.id === id ? { ...l, title } : l)))
}

export function useTopLayer(): Layer | undefined {
  return useSyncExternalStore((f) => {
    subs.add(f)
    return () => subs.delete(f)
  }, topLayer)
}

// --- the browser's Back --------------------------------------------------------------------------------

/** How many windows were open at a history entry: written in the entry itself, so a reload keeps it right. */
const depthOf = (state: unknown): number => {
  const n = state && typeof state === 'object' ? (state as { windows?: unknown }).windows : 0
  return typeof n === 'number' && n > 0 ? n : 0
}

/** A history.go() of ours is on its way: its popstate is not the person's. */
let travelling = 0
let queued: string | null = null
let waiting = false

function settleSoon() {
  if (!WEB || waiting) return
  waiting = true
  // Windows open and close in pairs (one replaces another): look once they all have.
  queueMicrotask(() => {
    waiting = false
    settle()
  })
}

/** One history entry per open window, no more and no less. */
function settle() {
  if (travelling) return
  const at = depthOf(history.state)
  const want = layers.length
  for (let n = at + 1; n <= want; n++) history.pushState({ windows: n }, '')
  if (want < at) {
    history.go(want - at)
    travelling = window.setTimeout(() => {
      // Nowhere to go back to (a restored tab): this entry becomes the screen's own.
      travelling = 0
      history.replaceState(layers.length ? { windows: layers.length } : null, '')
      arrive()
    }, 600)
  }
}

function arrive() {
  const to = queued
  queued = null
  if (to) navigate(to)
  settle()
}

function onPop() {
  if (travelling) {
    window.clearTimeout(travelling)
    travelling = 0
    arrive()
    return
  }
  const at = depthOf(history.state)
  if (at < layers.length) {
    for (const l of layers.slice(at).reverse()) l.leave()
    // A window that asks before closing is still there: it gets its entry back.
    window.setTimeout(settle, 60)
  } else settle()
}

/** To another screen. From inside a window, its history entry becomes the new screen's: Back returns to the one before. */
export function navigate(hash: string) {
  if (!WEB) {
    if (location.hash !== hash) location.hash = hash
  } else if (travelling) queued = hash
  else if (depthOf(history.state) > 0) history.replaceState(null, '', hash)
  else if (location.hash !== hash) location.hash = hash
}

if (WEB) {
  window.addEventListener('popstate', onPop)
  settleSoon()
}
