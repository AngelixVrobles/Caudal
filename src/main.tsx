import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { store } from './data/store'
import { initAI } from './features/ai'
import { initSync } from './features/sync'
import { App, reportWriteError } from './app/App'
import { WEB, isStandalone } from './app/target'

store.onWriteError = reportWriteError
void store.start()
// Sync (web app) hears every change from the first one on.
initSync()
void initAI()

if (WEB && import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Keeps a copy of the app on this device, so it opens without a connection.
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {})
  })
}
// The installed app asks the browser to keep its data even when the device runs low on space.
if (WEB && isStandalone()) void navigator.storage?.persist?.().catch(() => false)

// Changes still on their way to the account: ask before the page closes.
window.addEventListener('beforeunload', (e) => {
  if (store.status.mode === 'db' && store.status.pending > 0) e.preventDefault()
})
// A phone can close a page in the background without warning: keep the last edits first.
window.addEventListener('pagehide', () => store.persistPending())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') store.persistPending()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
