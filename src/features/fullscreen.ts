import { useSyncExternalStore } from 'react'
import { toast } from '../ui/toast'
import { isStandalone } from '../app/target'

/**
 * Full screen hides Claude's bar above the app, and the browser's own bars too.
 * Browsers that cannot do it (iPhone, some in-app views) report false, and the app shows no button.
 * Neither does the installed app, which has no browser bars to hide.
 */
export function canFullscreen(): boolean {
  try {
    return document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === 'function' && !isStandalone()
  } catch {
    return false
  }
}

function subscribe(cb: () => void) {
  document.addEventListener('fullscreenchange', cb)
  return () => document.removeEventListener('fullscreenchange', cb)
}

export function useFullscreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !!document.fullscreenElement,
    () => false,
  )
}

/** Call it from a click or a key press: browsers refuse full screen otherwise. */
export async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
  } catch {
    toast('Este navegador no permitió la pantalla completa.', { tone: 'error' })
  }
}
