import type { Dictation } from '../app/platform'
import { store } from '../data/store'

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
  onstart: (() => void) | null
  onresult: ((e: ResultEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionCtor = new () => Recognition

function ctor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Errors in the shape the dictation hook already reads (`code`). */
const fail = (code: string) => Object.assign(new Error(code), { code })

/**
 * Dictation through the browser's own speech recognition, for the standalone app.
 * Same events as Claude's dictation: partial text while speaking, final text, and listening/idle.
 */
export function webSpeech(): Dictation | null {
  const Ctor = ctor()
  if (!Ctor) return null
  const on = { partial: [] as ((e: { text: string }) => void)[], final: [] as ((e: { text: string }) => void)[], state: [] as ((e: { state: string }) => void)[] }
  let rec: Recognition | null = null
  const run = (lang: string, retry: boolean) =>
    new Promise<void>((resolve, reject) => {
      const r = new Ctor()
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
        if (e.error === 'language-not-supported' && retry) {
          run('es-US', false).then(resolve, reject)
          return
        }
        reject(fail(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'not_granted' : e.error === 'aborted' ? 'dismissed' : 'error'))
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
    start: () => run(store.data.settings?.locale ?? 'es-DO', true),
    stop: async () => {
      rec?.stop()
    },
  }
}
