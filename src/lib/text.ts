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

/** "Altice" and "Altice factura", whichever way round. */
export function sameMerchant(a: string, b: string): boolean {
  const [x, y] = [merchantKey(a), merchantKey(b)]
  return !!x && !!y && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `))
}

// The usual first names here, without accents.
const FIRST_NAMES = new Set(
  (
    'maria jose juan ana luis carlos pedro miguel rafael francisco ramon manuel julio jesus angel daniel david jorge victor hector felix santiago antonio fernando roberto ricardo eduardo alejandro andres diego gabriel sergio oscar mario martin nelson wilson junior yunior kelvin kevin jonathan johnny jhonny michael brian bryan christian cristian alexander alex starlin enmanuel emmanuel emanuel samuel joel elias isaac moises ismael ruben raul rene robinson edwin edgar elvis freddy fredy frank franklin henry hugo ivan jairo javier jason joaquin leonardo lorenzo marcos mateo mauricio melvin nicolas omar orlando pablo ramiro randy reynaldo rodolfo rolando ronald tomas vicente wander william yeison cesar adrian agustin alberto alfredo arturo benjamin bernardo emilio enrique ernesto esteban fausto felipe fidel gerardo gregorio guillermo gustavo ignacio leonel lucas marino maximo nestor noel octavio osvaldo rodrigo simon ulises vladimir wilfredo wilkin ' +
    'carmen rosa luz altagracia juana josefina mercedes milagros teresa elizabeth yolanda margarita marta martha patricia sandra claudia laura carolina paola andrea daniela gabriela alejandra natalia camila valentina sofia isabel elena gloria lucia luisa julia irene karina katherine karla carla diana esther eva fatima francisca ingrid jacqueline jennifer yenifer jessica yesenia johanna yohanna josefa leidy lisbeth lorena marisol maribel marlene michelle miguelina minerva mirian miriam nancy nathalie nicole noemi paula pamela raquel rebeca ramona rosanna ruth sara silvia sonia stephanie susana vanessa veronica victoria virginia wendy yanet yaritza yasmin yudelka xiomara zoila'
  ).split(' '),
)

/** How to greet someone in a message: «María Pérez» is María, but «Salón Bella» and «Doña Carmen» go whole. */
export function greetName(name: string): string {
  const t = name.trim().replace(/\s+/g, ' ')
  const [first] = t.split(' ')
  return FIRST_NAMES.has(norm(first)) && !/ (y|e|&) |,/.test(t) ? first : t
}

export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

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
