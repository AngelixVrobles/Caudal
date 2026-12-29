import { parseAmount } from './money'
import { norm } from './text'

const UNITS: Record<string, number> = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
}
const TEENS: Record<string, number> = {
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
}
const TENS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 }
const HUNDREDS: Record<string, number> = {
  cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600,
  setecientos: 700, ochocientos: 800, novecientos: 900,
}
for (const [w, v] of Object.entries(HUNDREDS)) if (w.endsWith('os')) HUNDREDS[w.replace(/os$/, 'as')] = v

interface Word {
  /** The word, without the comma or the full stop after it. */
  n: string
  tail: string
  /** A figure, with the symbol stuck to it, if any: "RD$2". */
  figure?: { head: string; value: number }
}

function toWord(raw: string): Word {
  const tail = /[.,;:!?)]*$/.exec(raw)?.[0] ?? ''
  const own = raw.slice(0, raw.length - tail.length)
  const m = /^(rd\$|us\$|\$|€|£)?(\d[\d.,]*)$/i.exec(own)
  const cents = m && parseAmount(m[2])
  return { n: norm(own), tail, ...(m && typeof cents === 'number' ? { figure: { head: m[1] ?? '', value: cents / 100 } } : {}) }
}

/** What a run of number words comes to, and where it ends. */
interface Run {
  value: number
  to: number
  /** How many of them are words, not figures. */
  words: number
  head: string
}

/** The number that starts at a word: "mil quinientos", "2 mil 500", "treinta y cinco". */
function readNumber(w: Word[], from: number): Run | null {
  let to = from
  let words = 0
  let head = ''
  // A comma ends the number: "veinte, treinta" are two.
  const at = (i: number) => (i > from && w[i - 1]?.tail ? undefined : w[i])
  const step = (n: number) => {
    to += n
    words += n
  }
  /** Up to 999, or a figure. */
  const hundreds = (): { v: number; figure: boolean } | null => {
    const first = at(to)
    if (!first) return null
    if (first.figure) {
      if (to === from) head = first.figure.head
      to++
      return { v: first.figure.value, figure: true }
    }
    let v = 0
    const start = to
    if (HUNDREDS[first.n]) {
      v += HUNDREDS[first.n]
      step(1)
    }
    const next = at(to)
    if (next && TENS[next.n]) {
      v += TENS[next.n]
      step(1)
      const unit = at(to)?.n === 'y' ? UNITS[at(to + 1)?.n ?? ''] : undefined
      if (unit) {
        v += unit
        step(2)
      }
    } else if (next && (TEENS[next.n] || UNITS[next.n])) {
      v += TEENS[next.n] ?? UNITS[next.n]
      step(1)
    }
    return to > start ? { v, figure: false } : null
  }

  let part = hundreds()
  let value = 0
  if (/^millon(es)?$/.test(at(to)?.n ?? '')) {
    value += (part?.v ?? 1) * 1_000_000
    step(1)
    if (at(to)?.n === 'y' && at(to + 1)?.n === 'medio') {
      value += 500_000
      step(2)
      return { value, to, words, head }
    }
    part = at(to)?.figure ? null : hundreds()
  }
  if (at(to)?.n === 'mil' || (part?.figure && at(to)?.n === 'k')) {
    value += (part?.v ?? 1) * 1000
    step(1)
    // "2 mil 500" goes on; in "2 mil 5 sacos" the 5 is something else.
    const next = at(to)?.figure
    if (!next || (next.value >= 100 && next.value < 1000)) value += hundreds()?.v ?? 0
  } else value += part?.v ?? 0
  return words ? { value: Math.round(value * 100) / 100, to, words, head } : null
}

/** A price for each follows: "dos cafés a 75", "tres x 150", "cinco sacos, 1850 c/u". */
const PRICED = /(^|\s)(a|x|×|@)\s+(rd\$|us\$|\$)?\s*\d|c\/u|cada un[oa]/i
const PARTS = /^(cuotas?|meses|pagos)$/

/**
 * Numbers said in words, as figures: "mil quinientos de gasolina" is "1500 de gasolina", and "2 mil 500" is "2500".
 * Dictation writes them either way. Small ones on their own stay as they are ("tres leches", "dos cafés 150") unless
 * the line gives a price for each, or they count days or instalments, or tell the time.
 */
export function figures(text: string): string {
  const raw = text.split(/(\s+)/)
  const w = raw.filter((_, i) => i % 2 === 0).map(toWord)
  const gap = (i: number) => raw[i * 2 - 1] ?? ''
  const out: string[] = []
  const small: { at: number; value: number; tail: string }[] = []
  for (let i = 0; i < w.length; ) {
    const prev = w[i - 1]?.n ?? ''
    const run = readNumber(w, i)
    // "por ciento" and "a 2500 el ciento" are not a hundred of anything.
    const said = !!run && !(/^cien(to)?$/.test(w[i].n) && run.words === 1 && (prev === 'por' || prev === 'el'))
    if (!run || !said) {
      out.push((i ? gap(i) : '') + raw[i * 2])
      i++
      continue
    }
    const tail = w[run.to - 1].tail
    if (run.words === 1 && run.to === i + 1 && run.value < 10) {
      // "hace dos días", "en dos semanas", "en tres cuotas", "a las dos", "a la una".
      const next = w[i + 1]?.n ?? ''
      const counted = (run.value > 1 && (prev === 'hace' || (prev === 'en' && /^(dias|semanas)$/.test(next)) || PARTS.test(next))) || (/^las?$/.test(prev) && w[i - 2]?.n === 'a')
      if (run.value > 1 && !counted) small.push({ at: out.length, value: run.value, tail })
      out.push((i ? gap(i) : '') + (counted ? run.value + tail : raw[i * 2]))
      i++
      continue
    }
    // "2 millones de dólares": the currency right after the figure.
    const de = w[run.to]?.n === 'de' && !tail && run.value >= 1_000_000 && /^(pesos|dolares|euros)$/.test(w[run.to + 1]?.n ?? '')
    out.push(`${i ? gap(i) : ''}${run.head}${run.value}${tail}`)
    i = run.to + (de ? 1 : 0)
  }
  for (const k of small) if (PRICED.test(out.slice(k.at + 1).join(''))) out[k.at] = out[k.at].replace(/\S+$/, `${k.value}${k.tail}`)
  return halves(out.join(''))
}

const PARTS_OF_ONE: Record<string, string> = { '1/2': '.5', '1/4': '.25', '3/4': '.75' }

/** "2 1/2 libras" and "5 libras y media": 2.5 and 5.5. Not "a las 2 y media". */
const halves = (text: string) =>
  text
    .replace(/(^|\s)(\d+)\s+(1\/2|1\/4|3\/4)(?=\s+\p{L})/gu, (_m, gap: string, n: string, part: string) => gap + n + PARTS_OF_ONE[part])
    .replace(/(a\s+las?\s+)?(^|\s|\b)(\d+)((?:\s+\p{L}+)?)\s+y\s+medi[oa](?=\s|$)/giu, (all: string, time: string | undefined, gap: string, n: string, thing: string) => (time ? all : `${gap}${n}.5${thing}`))
