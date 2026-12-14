import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { store } from './data/store'
import { initAI } from './features/ai'
import { App, reportWriteError } from './app/App'

store.onWriteError = reportWriteError
void store.start()
void initAI()

// Changes still on their way to the account: ask before the page closes.
window.addEventListener('beforeunload', (e) => {
  if (store.status.mode === 'db' && store.status.pending > 0) e.preventDefault()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
