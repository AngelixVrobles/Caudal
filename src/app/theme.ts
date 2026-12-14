import { useEffect } from 'react'
import type { Theme } from '../data/types'

/** The mode to paint: an explicit choice, else the host's data-theme, else the OS. */
export function resolveMode(theme: Theme): 'dark' | 'light' {
  if (theme === 'dark' || theme === 'light') return theme
  const host = document.documentElement.getAttribute('data-theme')
  if (host === 'dark' || host === 'light') return host
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function paint(theme: Theme) {
  const m = resolveMode(theme)
  const root = document.documentElement
  if (root.getAttribute('data-mode') !== m) root.setAttribute('data-mode', m)
  root.style.colorScheme = m
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', m === 'dark' ? '#000000' : '#ffffff')
  try {
    localStorage.setItem('caudal:mode', m)
  } catch {
    /* ignore */
  }
}

export function useThemeSync(theme: Theme) {
  useEffect(() => {
    paint(theme)
    if (theme !== 'system') return
    const apply = () => paint(theme)
    const mq = window.matchMedia?.('(prefers-color-scheme: light)')
    mq?.addEventListener('change', apply)
    const mo = new MutationObserver(apply)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      mq?.removeEventListener('change', apply)
      mo.disconnect()
    }
  }, [theme])
}
