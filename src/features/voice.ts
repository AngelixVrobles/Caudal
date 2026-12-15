import { useEffect, useRef, useState } from 'react'
import { use, errCode, type Dictation } from '../app/platform'
import { WEB } from '../app/target'
import { webSpeech } from './webSpeech'

// One dictation namespace for the page; events go to whichever control started it.
let dict: Dictation | null = null
let wired = false
let denied = false
type Listener = { partial: (t: string) => void; final: (t: string) => void; state: (s: string) => void }
let active: Listener | null = null
const ready = new Set<() => void>()

// Inside Claude: Claude's dictation. The standalone app uses the browser's own speech recognition.
void use<Dictation>('dictation').then((found) => {
  const d = found ?? (WEB ? webSpeech() : null)
  if (!d) return
  dict = d
  if (!wired) {
    wired = true
    d.onPartial(({ text }) => active?.partial(text))
    d.onFinal(({ text }) => active?.final(text))
    d.onState(({ state }) => active?.state(state))
  }
  for (const f of ready) f()
})

export function useDictation(onDone: (text: string) => void) {
  const [available, setAvailable] = useState(!!dict && !denied)
  const [listening, setListening] = useState(false)
  const [partial, setPartial] = useState('')
  const [error, setError] = useState('')
  const acc = useRef('')
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })
  useEffect(() => {
    const f = () => setAvailable(!!dict && !denied)
    ready.add(f)
    f()
    return () => {
      ready.delete(f)
    }
  }, [])
  const me = useRef<Listener>({
    partial: (t) => setPartial(t),
    final: (t) => {
      acc.current = `${acc.current} ${t}`.trim()
      setPartial('')
    },
    state: (s) => {
      if (s === 'listening') setListening(true)
      else {
        setListening(false)
        setPartial('')
        const text = acc.current.trim()
        acc.current = ''
        if (active === me.current) active = null
        if (text) done.current(text)
      }
    },
  })
  useEffect(
    () => () => {
      if (active === me.current) {
        active = null
        void dict?.stop().catch(() => undefined)
      }
    },
    [],
  )
  /** Call straight from a click: nothing may be awaited before start(). */
  const start = () => {
    if (!dict) return
    setError('')
    acc.current = ''
    active = me.current
    setListening(true)
    dict.start().catch((e: unknown) => {
      setListening(false)
      const code = errCode(e)
      if (code === 'not_granted') {
        denied = true
        setAvailable(false)
        setError('No diste permiso para el micrófono. Puedes escribir en su lugar.')
      } else if (code !== 'dismissed') setError('No se pudo iniciar el dictado.')
      if (active === me.current) active = null
    })
  }
  const stop = () => {
    void dict?.stop().catch(() => undefined)
  }
  return { available, listening, partial, error, start, stop }
}

/** Whether dictation can run here, without claiming the shared listener. */
export function useDictationAvailable(): boolean {
  const [a, setA] = useState(!!dict && !denied)
  useEffect(() => {
    const f = () => setA(!!dict && !denied)
    ready.add(f)
    f()
    return () => {
      ready.delete(f)
    }
  }, [])
  return a
}
