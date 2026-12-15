import type { Dictation } from '../app/platform'

/** The slice of the Web Speech API that dictation needs (Chrome, Edge, Safari). */
interface Alt {
  transcript: string
}
interface Result {
  isFinal: boolean
  0: Alt
}
interface ResultEvent {
  resultIndex: number
  results: { length: number; [i: number]: Result }
}
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  /** On-device recognition (current spec). */
  processLocally?: boolean
  /** On-device recognition (Chrome's earlier trial). */
  mode?: string
  onstart: (() => void) | null
  onresult: ((e: ResultEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type Options = { langs: string[]; processLocally: boolean }
interface RecognitionCtor {
  new (): Recognition
  available?: (o: Options) => Promise<string>
  install?: (o: Options) => Promise<boolean>
  availableOnDevice?: (lang: string) => Promise<string>
  installOnDevice?: (lang: string) => Promise<boolean>
}

function ctor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Whether the browser has speech recognition at all. */
export const speechApi = () => !!ctor()

/** Whether the browser has the call that says what it can recognise on the device. */
export const localCall = () => {
  const C = ctor()
  return !!(C?.available || C?.availableOnDevice)
}

/**
 * Recognition that runs on this device, so the voice never leaves it.
 * 'unsupported': this browser can't do it at all (Safari, Firefox, phones today).
 */
export type LocalSpeech = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported'

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('timeout')), ms))])

/** Finds the first of `langs` this browser can recognise on the device; an installed one wins over one still to download. */
export async function probeLocal(langs: string[]): Promise<{ status: LocalSpeech; lang: string | null }> {
  const C = ctor()
  const ask = C?.available ? (lang: string) => C.available!({ langs: [lang], processLocally: true }) : C?.availableOnDevice ? (lang: string) => C.availableOnDevice!(lang) : null
  if (!ask) return { status: 'unsupported', lang: null }
  let later: { status: LocalSpeech; lang: string } | null = null
  for (const lang of langs) {
    let s: string
    try {
      s = await withTimeout(ask(lang), 4000)
    } catch {
      continue
    }
    if (s === 'available') return { status: 'available', lang }
    if ((s === 'downloadable' || s === 'downloading') && (!later || (s === 'downloading' && later.status === 'downloadable'))) later = { status: s, lang }
  }
  return later ?? { status: 'unavailable', lang: null }
}

/** Downloads the on-device language. Call it straight from a click: the browser only downloads on a person's action. */
export function installLocal(lang: string): Promise<boolean> {
  const C = ctor()
  try {
    if (C?.install) return C.install({ langs: [lang], processLocally: true }).then(Boolean)
    if (C?.installOnDevice) return C.installOnDevice(lang).then(Boolean)
  } catch {
    // fall through
  }
  return Promise.resolve(false)
}

/** Who processes the voice when the browser's online recognition is used. Every browser on iPhone and iPad uses Apple's. */
export function speechVendor(): string | null {
  if (typeof navigator === 'undefined') return null
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'Apple'
  if (/Edg\//.test(ua)) return 'Microsoft'
  if (/SamsungBrowser|OPR\//.test(ua)) return null
  if (/Chrome\//.test(ua)) return 'Google'
  if (/Apple/.test(navigator.vendor)) return 'Apple'
  return null
}

/** Errors in the shape the dictation hook already reads (`code`). */
const fail = (code: string) => Object.assign(new Error(code), { code })

/**
 * Dictation through the browser's own speech recognition, for the standalone app.
 * Same events as Claude's dictation: partial text while speaking, final text, and listening/idle.
 * `mode()` says, at each start, whether to recognise on the device (and in which language) or online.
 */
export function webSpeech(mode: () => { local: string | null; lang: string }): Dictation | null {
  const Ctor = ctor()
  if (!Ctor) return null
  const on = { partial: [] as ((e: { text: string }) => void)[], final: [] as ((e: { text: string }) => void)[], state: [] as ((e: { state: string }) => void)[] }
  let rec: Recognition | null = null
  const run = (lang: string, local: boolean, retry: boolean) =>
    new Promise<void>((resolve, reject) => {
      const r = new Ctor()
      if (local) {
        if ('processLocally' in r) r.processLocally = true
        else if ('mode' in r) r.mode = 'ondevice-only'
        else return reject(fail('local_unavailable'))
      }
      rec = r
      let started = false
      r.lang = lang
      r.interimResults = true
      r.continuous = false
      r.maxAlternatives = 1
      r.onstart = () => {
        started = true
        for (const f of on.state) f({ state: 'listening' })
        resolve()
      }
      r.onresult = (e) => {
        let interim = ''
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i]
          const text = res[0]?.transcript ?? ''
          if (res.isFinal) {
            if (text.trim()) for (const f of on.final) f({ text: text.trim() })
          } else interim += text
        }
        for (const f of on.partial) f({ text: interim.trim() })
      }
      r.onerror = (e) => {
        if (started) return
        rec = null
        if (e.error === 'not-allowed') return reject(fail('not_granted'))
        if (e.error === 'aborted') return reject(fail('dismissed'))
        // On the device, the browser answers 'service-not-allowed' when the language isn't there (any more).
        if (local && (e.error === 'service-not-allowed' || e.error === 'language-not-supported')) return reject(fail('local_unavailable'))
        if (e.error === 'language-not-supported' && retry) {
          run('es-US', false, false).then(resolve, reject)
          return
        }
        reject(fail(e.error === 'service-not-allowed' ? 'not_granted' : 'error'))
      }
      r.onend = () => {
        if (rec === r) rec = null
        if (started) for (const f of on.state) f({ state: 'idle' })
      }
      try {
        r.start()
      } catch {
        rec = null
        reject(fail('error'))
      }
    })
  return {
    onPartial: (cb) => on.partial.push(cb),
    onFinal: (cb) => on.final.push(cb),
    onState: (cb) => on.state.push(cb),
    start: () => {
      const m = mode()
      return m.local ? run(m.local, true, false) : run(m.lang, false, true)
    },
    stop: async () => {
      rec?.stop()
    },
  }
}
