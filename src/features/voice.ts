import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { use, errCode, type Dictation } from '../app/platform'
import { WEB } from '../app/target'
import { store } from '../data/store'
import { installLocal, localCall, probeLocal, speechApi, speechVendor, webSpeech, type LocalSpeech } from './webSpeech'

// --- the web app's dictation: on the device by default, the browser's online service only if the person allows it ----------

/** Allowed on this device to use the browser's online recognition. Never synced: each browser is its own choice. */
const CLOUD_KEY = 'caudal:dictation-cloud'
/** The language that recognised on this device last time, so the microphone works at once on the next visit. */
const LOCAL_KEY = 'caudal:dictation-local'

/**
 * Only Google Chrome on a computer recognises speech on the device today. Other Chromium browsers expose the same
 * call without the recogniser behind it, and some close the page when it is asked: never ask them.
 */
function canAskLocal(): boolean {
  if (typeof navigator === 'undefined') return false
  const uad = (navigator as Navigator & { userAgentData?: { mobile?: boolean; brands?: { brand: string }[] } }).userAgentData
  return !!uad && !uad.mobile && !!uad.brands?.some((b) => b.brand === 'Google Chrome') && localCall()
}

export interface DictSetup {
  /** The browser has speech recognition at all. */
  api: boolean
  /** 'unknown': not asked yet (asked when the person opens the microphone's setup or Ajustes). */
  local: LocalSpeech | 'checking' | 'unknown'
  /** The language found for on-device recognition. */
  lang: string | null
  cloud: boolean
  /** Who hears the voice when the online service is used (Google, Apple, Microsoft), when known. */
  vendor: string | null
  installing: boolean
  /** The setup sheet is showing. */
  open: boolean
}

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // the choice still holds until the page closes
  }
}
const readCloud = () => read(CLOUD_KEY) === '1'

const askable = WEB && speechApi() && canAskLocal()
const knownLang = askable ? read(LOCAL_KEY) : null

let setup: DictSetup = {
  api: WEB && speechApi(),
  local: !askable ? 'unsupported' : knownLang ? 'available' : 'unknown',
  lang: knownLang,
  cloud: WEB && readCloud(),
  vendor: WEB ? speechVendor() : null,
  installing: false,
  open: false,
}
const setupSubs = new Set<() => void>()
const setSetup = (p: Partial<DictSetup>) => {
  setup = { ...setup, ...p }
  for (const f of setupSubs) f()
}

export function useDictSetup(): DictSetup {
  return useSyncExternalStore(
    (f) => {
      setupSubs.add(f)
      return () => setupSubs.delete(f)
    },
    () => setup,
  )
}

/** Spanish first in the person's own variant; the browser may only have some of them on the device. */
function langs(): string[] {
  const own = store.data.settings?.locale ?? 'es-DO'
  return [...new Set([...(own.startsWith('es') ? [own] : []), 'es-US', 'es-419', 'es-MX', 'es-ES'])]
}

let probing: Promise<void> | null = null
/** Asks the browser again what it can recognise on this device. Only on a person's action, never as the page opens. */
export function refreshLocal(): Promise<void> {
  if (!askable) return Promise.resolve()
  if (setup.local === 'unknown') setSetup({ local: 'checking' })
  probing ??= probeLocal(langs())
    .then(({ status, lang }) => {
      write(LOCAL_KEY, status === 'available' ? lang : null)
      setSetup({ local: status, lang })
    })
    .catch(() => setSetup({ local: 'unavailable', lang: null }))
    .finally(() => {
      probing = null
    })
  return probing
}

/** Downloads on-device recognition. Call it straight from the click: the browser only downloads on a person's action. */
export async function installPrivate(): Promise<'ok' | 'downloading' | 'failed'> {
  const lang = setup.lang
  if (!lang || setup.installing) return 'failed'
  setSetup({ installing: true })
  try {
    await installLocal(lang)
  } catch {
    // the status below says what happened
  }
  await refreshLocal()
  setSetup({ installing: false })
  return setup.local === 'available' ? 'ok' : setup.local === 'downloading' ? 'downloading' : 'failed'
}

export function setCloudDictation(on: boolean) {
  write(CLOUD_KEY, on ? '1' : null)
  setSetup({ cloud: on })
}

if (WEB && setup.api) {
  window.addEventListener('storage', (e) => {
    if (e.key === CLOUD_KEY) setSetup({ cloud: readCloud() })
  })
}

/** Whether a start now would work without asking the person first. */
const webReady = () => setup.local === 'available' || setup.cloud

/** The start that asked for the setup sheet, run again when the person says go. */
let pendingBegin: (() => void) | null = null
let pendingOwner: object | null = null

export function closeDictationSetup() {
  pendingBegin = null
  pendingOwner = null
  setSetup({ open: false })
}

/** From the setup sheet's own button: starts the dictation the person asked for, inside this click. */
export function dictateNow() {
  const f = pendingBegin
  closeDictationSetup()
  if (f && webReady()) f()
}

/** What the person hears about where their voice goes, under the big microphone. */
export function dictationNote(s: DictSetup): string | null {
  if (!WEB) return null
  if (s.local === 'available') return 'Privado: tu voz no sale de este dispositivo.'
  if (s.cloud) return `Tu voz pasa por ${s.vendor ?? 'el servicio en línea del navegador'} para convertirse en texto.`
  return null
}

// --- one dictation namespace for the page; events go to whichever control started it ------------------------------------------

let dict: Dictation | null = null
let wired = false
let denied = false
type Listener = { partial: (t: string) => void; final: (t: string) => void; state: (s: string) => void }
let active: Listener | null = null
const ready = new Set<() => void>()

// Inside Claude: Claude's dictation. The standalone app uses the browser's own speech recognition, on the device when it can.
void use<Dictation>('dictation').then((found) => {
  const d =
    found ??
    (WEB
      ? webSpeech(() => ({
          local: setup.local === 'available' ? setup.lang : null,
          lang: store.data.settings?.locale ?? 'es-DO',
        }))
      : null)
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
      if (pendingOwner === me.current) {
        pendingBegin = null
        pendingOwner = null
      }
      if (active === me.current) {
        active = null
        void dict?.stop().catch(() => undefined)
      }
    },
    [],
  )
  const begin = () => {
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
      } else if (WEB && code === 'local_unavailable') {
        // The language was removed from this browser since: ask again next time.
        write(LOCAL_KEY, null)
        setSetup({ local: askable ? 'unknown' : 'unsupported', lang: null })
        setError('El dictado privado ya no está en este navegador. Toca el micrófono para volver a prepararlo.')
      } else if (code !== 'dismissed') setError('No se pudo iniciar el dictado.')
      if (active === me.current) active = null
    })
  }
  /** Call straight from a click: nothing may be awaited before start(). */
  const start = () => {
    if (!dict) return
    // The web app never sends the voice out unless the person said so: until then, the setup sheet asks.
    if (WEB && !webReady()) {
      pendingBegin = begin
      pendingOwner = me.current
      setError('')
      setSetup({ open: true })
      if (setup.local !== 'checking' && setup.local !== 'unsupported') void refreshLocal()
      return
    }
    begin()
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
