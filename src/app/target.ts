/**
 * Which Caudal this build is.
 * - Default build: the artifact that runs inside Claude (account storage, Claude features).
 * - `vite build --mode web`: the standalone web app, installed from the browser, data kept on the device.
 */
export const WEB = import.meta.env.MODE === 'web'

/** Opened as an installed app (home screen or desktop window), not in a browser tab. */
export function isStandalone(): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  } catch {
    return false
  }
}
