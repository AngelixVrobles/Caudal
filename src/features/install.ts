import { useSyncExternalStore } from 'react'
import { WEB, isStandalone } from '../app/target'
import { toast } from '../ui/toast'

/** Chrome, Edge and Android offer an install prompt; iPhone installs from Safari's Share menu instead. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
let installed = false
let ver = 0
const subs = new Set<() => void>()
const emit = () => {
  ver++
  for (const f of subs) f()
}

if (WEB && typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    installed = true
    emit()
  })
}

export function isIOS(): boolean {
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

export interface InstallState {
  /** Running as the installed app. */
  standalone: boolean
  /** Just installed from this tab. */
  installed: boolean
  /** The browser can show its own install prompt. */
  canPrompt: boolean
  /** iPhone or iPad: install by hand from the Share menu. */
  ios: boolean
}

export function useInstall(): InstallState {
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => ver,
  )
  return { standalone: isStandalone(), installed, canPrompt: !!deferred, ios: isIOS() }
}

/** Show the browser's install prompt. Call it from a click. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred
  if (!e) return false
  try {
    await e.prompt()
    const { outcome } = await e.userChoice
    deferred = null
    emit()
    return outcome === 'accepted'
  } catch {
    return false
  }
}

/** The install button: the browser's prompt, then a word on where to find the app. */
export async function installApp() {
  if (await promptInstall()) toast('Caudal quedó instalada. Ábrela desde tu pantalla de inicio o tus apps.')
}
