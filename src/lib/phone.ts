// Phone numbers as people type them, turned into what WhatsApp asks for: digits only, with the country first.

/** Country code and how long a number is without it, by region. */
const PLAN: Record<string, [code: string, length: number]> = {
  DO: ['1', 10], US: ['1', 10], PR: ['1', 10], CA: ['1', 10], MX: ['52', 10], CO: ['57', 10], AR: ['549', 10], CL: ['56', 9],
  PE: ['51', 9], UY: ['598', 8], BO: ['591', 8], PY: ['595', 9], EC: ['593', 9], GT: ['502', 8], CR: ['506', 8], HN: ['504', 8],
  NI: ['505', 8], SV: ['503', 8], PA: ['507', 8], VE: ['58', 10], ES: ['34', 9], BR: ['55', 11],
}

const digits = (s: string) => s.replace(/\D/g, '')

/** Whether it can be a phone number at all. */
export const phoneOk = (raw: string) => {
  const n = digits(raw).length
  return n >= 8 && n <= 15
}

/** "809-555-0123" in the Dominican Republic is "18095550123". Nothing when it is not a whole number. */
export function waNumber(raw: string, locale: string): string {
  const d = digits(raw)
  if (!phoneOk(raw)) return ''
  if (/^\s*(\+|00)/.test(raw)) return d.replace(/^00/, '')
  const [code, length] = PLAN[locale.split('-')[1] ?? ''] ?? ['', 0]
  // Written the local way, maybe with the 0 some countries put first.
  const own = d.length === length + 1 && d.startsWith('0') ? d.slice(1) : d
  return own.length === length ? code + own : d
}

/** Opens WhatsApp with the message written: to that number, or to whoever you pick there. */
export const waLink = (text: string, raw: string | undefined, locale: string) => `https://wa.me/${raw ? waNumber(raw, locale) : ''}?text=${encodeURIComponent(text)}`
