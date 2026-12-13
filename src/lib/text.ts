export function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const NOISE =
  /\b(s\.?a\.?( de c\.?v\.?)?|s\.?l\.?|s\.?a\.?s\.?|inc|llc|ltd|mx|mex|com|www|pago|compra|cargo|pos|tpv|ref|referencia|tarjeta|debito|credito|visa|mastercard|amex)\b/g

/** A stable key for "the same merchant": UBER *TRIP 8XK2 → "uber trip". */
export function merchantKey(payee: string): string {
  const k = norm(payee)
    .replace(/[*#_/\\|:;.,()[\]{}'"`~!?¿¡+=-]/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(NOISE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return k.split(' ').slice(0, 2).join(' ')
}

export function titleCase(s: string): string {
  return s
    .toLocaleLowerCase()
    .replace(/(^|[\s(/-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toLocaleUpperCase())
}

export function prettyPayee(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ')
  if (!t) return t
  // Leave mixed-case names alone; tidy SHOUTING or all-lowercase ones.
  if (t === t.toUpperCase() || t === t.toLowerCase()) return titleCase(t)
  return t
}

export function uid(len = 12): string {
  const a = new Uint8Array(len)
  crypto.getRandomValues(a)
  const abc = '0123456789abcdefghijklmnopqrstuvwxyz'
  let out = ''
  for (const b of a) out += abc[b % 36]
  return out
}

/** Similarity 0..1 between two short strings (token overlap). */
export function similar(a: string, b: string): number {
  const ta = new Set(norm(a).split(' ').filter(Boolean))
  const tb = new Set(norm(b).split(' ').filter(Boolean))
  if (!ta.size || !tb.size) return 0
  let hit = 0
  for (const t of ta) if (tb.has(t)) hit++
  return hit / Math.max(ta.size, tb.size)
}
