import { useEffect, type RefObject } from 'react'

/** A list that scrolls fades out where it goes on, as much as what it hides there (with the class .fade-more). */
export function useFadeMore(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const look = () => {
      el.style.setProperty('--above', `${Math.max(0, Math.min(36, el.scrollTop))}px`)
      el.style.setProperty('--below', `${Math.max(0, Math.min(56, el.scrollHeight - el.clientHeight - el.scrollTop))}px`)
    }
    look()
    const size = new ResizeObserver(look)
    size.observe(el)
    el.addEventListener('scroll', look, { passive: true })
    return () => {
      size.disconnect()
      el.removeEventListener('scroll', look)
    }
  }, [ref])
}
