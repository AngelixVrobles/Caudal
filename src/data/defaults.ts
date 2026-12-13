import type { Category, ColorKey, Settings, BudgetMethod, AccountType, Freq } from './types'

export const COLORS: Record<ColorKey, string> = {
  blue: '#3d5cf5',
  teal: '#00a87e',
  sky: '#007bc2',
  green: '#428619',
  yellow: '#b09000',
  orange: '#ec7e00',
  pink: '#e61e49',
  red: '#e23b4a',
  brown: '#936d62',
  gray: '#8d969e',
}
export const COLOR_KEYS = Object.keys(COLORS) as ColorKey[]
export const colorOf = (k: string | undefined) => COLORS[(k as ColorKey) ?? 'gray'] ?? COLORS.gray

/** Chart series in validated order (dataviz validator, dark #16181a and light #fff). */
export const SERIES = ['var(--c-s1)', 'var(--c-s2)', 'var(--c-s3)', 'var(--c-s4)', 'var(--c-s5)', 'var(--c-s6)', 'var(--c-s7)']
/** Goal colours follow the same order so a goal's colour is a validated series colour. */
export const GOAL_COLORS: ColorKey[] = ['blue', 'orange', 'teal', 'pink', 'sky', 'yellow', 'green']

type CatSeed = [id: string, name: string, kind: Category['kind'], group: Category['group'], flex: Category['flex'], icon: string, color: ColorKey]

const CATS: CatSeed[] = [
  ['vivienda', 'Vivienda', 'expense', 'needs', 'fixed', 'House', 'blue'],
  ['servicios', 'Servicios', 'expense', 'needs', 'fixed', 'Zap', 'yellow'],
  ['super', 'Súper', 'expense', 'needs', 'flexible', 'ShoppingCart', 'green'],
  ['transporte', 'Transporte', 'expense', 'needs', 'flexible', 'Car', 'sky'],
  ['salud', 'Salud', 'expense', 'needs', 'flexible', 'HeartPulse', 'red'],
  ['seguros', 'Seguros', 'expense', 'needs', 'nonmonthly', 'Shield', 'gray'],
  ['educacion', 'Educación', 'expense', 'needs', 'fixed', 'GraduationCap', 'blue'],
  ['familia', 'Familia', 'expense', 'needs', 'flexible', 'Users', 'teal'],
  ['restaurantes', 'Restaurantes', 'expense', 'wants', 'flexible', 'UtensilsCrossed', 'orange'],
  ['cafe', 'Café y antojos', 'expense', 'wants', 'flexible', 'Coffee', 'brown'],
  ['compras', 'Compras', 'expense', 'wants', 'flexible', 'ShoppingBag', 'pink'],
  ['suscripciones', 'Suscripciones', 'expense', 'wants', 'fixed', 'Repeat', 'blue'],
  ['ocio', 'Ocio', 'expense', 'wants', 'flexible', 'Ticket', 'orange'],
  ['viajes', 'Viajes', 'expense', 'wants', 'nonmonthly', 'Plane', 'sky'],
  ['cuidado', 'Cuidado personal', 'expense', 'wants', 'flexible', 'Sparkles', 'pink'],
  ['mascotas', 'Mascotas', 'expense', 'needs', 'flexible', 'PawPrint', 'brown'],
  ['regalos', 'Regalos', 'expense', 'wants', 'nonmonthly', 'Gift', 'red'],
  ['comisiones', 'Comisiones e intereses', 'expense', 'needs', 'flexible', 'Percent', 'gray'],
  ['impuestos', 'Impuestos', 'expense', 'needs', 'nonmonthly', 'Receipt', 'gray'],
  ['ahorro', 'Ahorro e inversión', 'expense', 'savings', 'fixed', 'PiggyBank', 'teal'],
  ['otros', 'Otros gastos', 'expense', 'wants', 'flexible', 'CircleDashed', 'gray'],
  ['salario', 'Salario', 'income', 'income', 'fixed', 'Briefcase', 'teal'],
  ['negocio', 'Negocio y freelance', 'income', 'income', 'flexible', 'Laptop', 'teal'],
  ['inversiones', 'Rendimientos', 'income', 'income', 'flexible', 'TrendingUp', 'teal'],
  ['reembolsos', 'Reembolsos', 'income', 'income', 'flexible', 'Undo2', 'teal'],
  ['otros_ingresos', 'Otros ingresos', 'income', 'income', 'flexible', 'Coins', 'teal'],
]

export function defaultCategories(): Category[] {
  return CATS.map(([id, name, kind, group, flex, icon, color], i) => ({ id, name, kind, group, flex, icon, color, order: i }))
}

export const GROUP_LABEL: Record<Category['group'], string> = {
  needs: 'Necesidades',
  wants: 'Deseos',
  savings: 'Ahorro',
  income: 'Ingresos',
}
export const FLEX_LABEL: Record<Category['flex'], string> = {
  fixed: 'Fijo',
  flexible: 'Flexible',
  nonmonthly: 'No mensual',
}

export const ACCOUNT_TYPES: { id: AccountType; label: string; icon: string; liquid: boolean; debt: boolean }[] = [
  { id: 'checking', label: 'Cuenta de débito', icon: 'Landmark', liquid: true, debt: false },
  { id: 'cash', label: 'Efectivo', icon: 'Banknote', liquid: true, debt: false },
  { id: 'wallet', label: 'Billetera digital', icon: 'Smartphone', liquid: true, debt: false },
  { id: 'savings', label: 'Ahorro', icon: 'PiggyBank', liquid: false, debt: false },
  { id: 'credit', label: 'Tarjeta de crédito', icon: 'CreditCard', liquid: false, debt: true },
  { id: 'investment', label: 'Inversión', icon: 'TrendingUp', liquid: false, debt: false },
  { id: 'loan', label: 'Préstamo', icon: 'HandCoins', liquid: false, debt: true },
]
export const accountTypeInfo = (t: AccountType) => ACCOUNT_TYPES.find((a) => a.id === t) ?? ACCOUNT_TYPES[0]
export const isDebtType = (t: AccountType) => t === 'credit' || t === 'loan'

export const FREQ_LABEL: Record<Freq, string> = {
  weekly: 'Cada semana',
  biweekly: 'Cada 2 semanas',
  semimonthly: 'Quincenal (15 y fin de mes)',
  monthly: 'Cada mes',
  bimonthly: 'Cada 2 meses',
  quarterly: 'Cada 3 meses',
  semiannual: 'Cada 6 meses',
  yearly: 'Cada año',
}
/** Average occurrences per month, for monthly equivalents. */
export const FREQ_PER_MONTH: Record<Freq, number> = {
  weekly: 52 / 12,
  biweekly: 26 / 12,
  semimonthly: 2,
  monthly: 1,
  bimonthly: 0.5,
  quarterly: 1 / 3,
  semiannual: 1 / 6,
  yearly: 1 / 12,
}

export const METHODS: { id: BudgetMethod; name: string; short: string; desc: string }[] = [
  {
    id: 'flex',
    name: 'Flexible',
    short: 'Fijos + un solo número para lo demás',
    desc: 'Tus gastos fijos se cubren solos y todo lo demás comparte un único límite mensual. El más fácil de mantener.',
  },
  {
    id: 'categories',
    name: 'Por categorías',
    short: 'Un límite para cada categoría',
    desc: 'Pones un tope a cada categoría y ves en qué vas bien y en cuál te pasas.',
  },
  {
    id: 'zero',
    name: 'Base cero',
    short: 'Cada peso con una tarea',
    desc: 'Asignas todo tu ingreso entre categorías y metas hasta que lo por asignar quede en cero.',
  },
  {
    id: '503020',
    name: '50/30/20',
    short: 'Necesidades, deseos y ahorro',
    desc: 'Repartes el ingreso en tres bolsas: necesidades, deseos y ahorro, con porcentajes ajustables.',
  },
]

export function localeGuess(): { locale: string; currency: string } {
  const langs = (navigator.languages?.length ? navigator.languages : [navigator.language || 'es-MX']).map((l) => l || '')
  const map: Record<string, string> = {
    MX: 'MXN', US: 'USD', ES: 'EUR', CO: 'COP', AR: 'ARS', CL: 'CLP', PE: 'PEN', UY: 'UYU', BO: 'BOB', PY: 'PYG',
    GT: 'GTQ', CR: 'CRC', DO: 'DOP', HN: 'HNL', NI: 'NIO', PA: 'PAB', VE: 'VES', EC: 'USD', SV: 'USD', PR: 'USD',
  }
  for (const l of langs) {
    const m = /^es-([A-Z]{2})/i.exec(l)
    if (m) {
      const cc = m[1].toUpperCase()
      return { locale: `es-${cc}`, currency: map[cc] ?? 'USD' }
    }
  }
  return { locale: 'es-MX', currency: 'MXN' }
}

export function defaultSettings(over: Partial<Settings> = {}): Settings {
  const g = localeGuess()
  return {
    v: 1,
    baseCurrency: g.currency,
    locale: g.locale,
    rates: {},
    method: 'flex',
    startDay: 1,
    theme: 'dark',
    onboarded: false,
    buffer: 0,
    split: { needs: 50, wants: 30, savings: 20 },
    ai: true,
    createdAt: Date.now(),
    ...over,
  }
}

// --- Merchant and keyword knowledge (Spanish-speaking markets) -------------

/** [pattern (normalized), display name, category id]. Longer patterns first. */
export const MERCHANTS: [string, string, string][] = [
  ['uber eats', 'Uber Eats', 'restaurantes'],
  ['didi food', 'DiDi Food', 'restaurantes'],
  ['rappi', 'Rappi', 'restaurantes'],
  ['pedidos ya', 'PedidosYa', 'restaurantes'],
  ['pedidosya', 'PedidosYa', 'restaurantes'],
  ['ifood', 'iFood', 'restaurantes'],
  ['glovo', 'Glovo', 'restaurantes'],
  ['just eat', 'Just Eat', 'restaurantes'],
  ['mcdonalds', "McDonald's", 'restaurantes'],
  ['mc donalds', "McDonald's", 'restaurantes'],
  ['burger king', 'Burger King', 'restaurantes'],
  ['kfc', 'KFC', 'restaurantes'],
  ['dominos', "Domino's", 'restaurantes'],
  ['little caesars', 'Little Caesars', 'restaurantes'],
  ['vips', 'Vips', 'restaurantes'],
  ['sanborns', 'Sanborns', 'restaurantes'],
  ['starbucks', 'Starbucks', 'cafe'],
  ['cielito', 'Cielito Querido', 'cafe'],
  ['juan valdez', 'Juan Valdez', 'cafe'],
  ['tim hortons', 'Tim Hortons', 'cafe'],
  ['punta del cielo', 'Punta del Cielo', 'cafe'],
  ['uber', 'Uber', 'transporte'],
  ['didi', 'DiDi', 'transporte'],
  ['cabify', 'Cabify', 'transporte'],
  ['indriver', 'inDrive', 'transporte'],
  ['indrive', 'inDrive', 'transporte'],
  ['bolt', 'Bolt', 'transporte'],
  ['beat', 'Beat', 'transporte'],
  ['pemex', 'Pemex', 'transporte'],
  ['shell', 'Shell', 'transporte'],
  ['mobil', 'Mobil', 'transporte'],
  ['repsol', 'Repsol', 'transporte'],
  ['cepsa', 'Cepsa', 'transporte'],
  ['ypf', 'YPF', 'transporte'],
  ['terpel', 'Terpel', 'transporte'],
  ['primax', 'Primax', 'transporte'],
  ['copec', 'Copec', 'transporte'],
  ['g500', 'G500', 'transporte'],
  ['bodega aurrera', 'Bodega Aurrera', 'super'],
  ['aurrera', 'Bodega Aurrera', 'super'],
  ['walmart', 'Walmart', 'super'],
  ['soriana', 'Soriana', 'super'],
  ['chedraui', 'Chedraui', 'super'],
  ['la comer', 'La Comer', 'super'],
  ['heb', 'HEB', 'super'],
  ['costco', 'Costco', 'super'],
  ['sams', "Sam's Club", 'super'],
  ['superama', 'Superama', 'super'],
  ['city market', 'City Market', 'super'],
  ['oxxo', 'OXXO', 'super'],
  ['seven eleven', '7-Eleven', 'super'],
  ['7 eleven', '7-Eleven', 'super'],
  ['mercadona', 'Mercadona', 'super'],
  ['carrefour', 'Carrefour', 'super'],
  ['lidl', 'Lidl', 'super'],
  ['alcampo', 'Alcampo', 'super'],
  ['eroski', 'Eroski', 'super'],
  ['exito', 'Éxito', 'super'],
  ['jumbo', 'Jumbo', 'super'],
  ['lider', 'Líder', 'super'],
  ['tottus', 'Tottus', 'super'],
  ['plaza vea', 'Plaza Vea', 'super'],
  ['olimpica', 'Olímpica', 'super'],
  ['coto', 'Coto', 'super'],
  ['disco', 'Disco', 'super'],
  ['ara', 'Ara', 'super'],
  ['d1', 'D1', 'super'],
  ['cornershop', 'Cornershop', 'super'],
  ['netflix', 'Netflix', 'suscripciones'],
  ['spotify', 'Spotify', 'suscripciones'],
  ['disney', 'Disney+', 'suscripciones'],
  ['hbo', 'Max', 'suscripciones'],
  ['prime video', 'Prime Video', 'suscripciones'],
  ['amazon prime', 'Amazon Prime', 'suscripciones'],
  ['youtube', 'YouTube Premium', 'suscripciones'],
  ['icloud', 'iCloud+', 'suscripciones'],
  ['apple com bill', 'Apple', 'suscripciones'],
  ['google one', 'Google One', 'suscripciones'],
  ['google storage', 'Google One', 'suscripciones'],
  ['chatgpt', 'ChatGPT', 'suscripciones'],
  ['openai', 'OpenAI', 'suscripciones'],
  ['claude', 'Claude', 'suscripciones'],
  ['anthropic', 'Claude', 'suscripciones'],
  ['crunchyroll', 'Crunchyroll', 'suscripciones'],
  ['paramount', 'Paramount+', 'suscripciones'],
  ['vix', 'ViX', 'suscripciones'],
  ['deezer', 'Deezer', 'suscripciones'],
  ['canva', 'Canva', 'suscripciones'],
  ['adobe', 'Adobe', 'suscripciones'],
  ['microsoft', 'Microsoft 365', 'suscripciones'],
  ['dropbox', 'Dropbox', 'suscripciones'],
  ['xbox', 'Xbox', 'suscripciones'],
  ['playstation', 'PlayStation', 'suscripciones'],
  ['nintendo', 'Nintendo', 'suscripciones'],
  ['smart fit', 'Smart Fit', 'cuidado'],
  ['smartfit', 'Smart Fit', 'cuidado'],
  ['sports world', 'Sports World', 'cuidado'],
  ['sephora', 'Sephora', 'cuidado'],
  ['mercado libre', 'Mercado Libre', 'compras'],
  ['mercadolibre', 'Mercado Libre', 'compras'],
  ['amazon', 'Amazon', 'compras'],
  ['liverpool', 'Liverpool', 'compras'],
  ['palacio de hierro', 'El Palacio de Hierro', 'compras'],
  ['el corte ingles', 'El Corte Inglés', 'compras'],
  ['zara', 'Zara', 'compras'],
  ['shein', 'Shein', 'compras'],
  ['temu', 'Temu', 'compras'],
  ['coppel', 'Coppel', 'compras'],
  ['ikea', 'IKEA', 'compras'],
  ['home depot', 'The Home Depot', 'compras'],
  ['falabella', 'Falabella', 'compras'],
  ['ripley', 'Ripley', 'compras'],
  ['aliexpress', 'AliExpress', 'compras'],
  ['telcel', 'Telcel', 'servicios'],
  ['movistar', 'Movistar', 'servicios'],
  ['att', 'AT&T', 'servicios'],
  ['izzi', 'izzi', 'servicios'],
  ['totalplay', 'Totalplay', 'servicios'],
  ['telmex', 'Telmex', 'servicios'],
  ['megacable', 'Megacable', 'servicios'],
  ['claro', 'Claro', 'servicios'],
  ['entel', 'Entel', 'servicios'],
  ['vodafone', 'Vodafone', 'servicios'],
  ['tigo', 'Tigo', 'servicios'],
  ['cfe', 'CFE', 'servicios'],
  ['naturgy', 'Naturgy', 'servicios'],
  ['iberdrola', 'Iberdrola', 'servicios'],
  ['endesa', 'Endesa', 'servicios'],
  ['enel', 'Enel', 'servicios'],
  ['epm', 'EPM', 'servicios'],
  ['cinepolis', 'Cinépolis', 'ocio'],
  ['cinemex', 'Cinemex', 'ocio'],
  ['cinemark', 'Cinemark', 'ocio'],
  ['ticketmaster', 'Ticketmaster', 'ocio'],
  ['steam', 'Steam', 'ocio'],
  ['airbnb', 'Airbnb', 'viajes'],
  ['booking', 'Booking.com', 'viajes'],
  ['expedia', 'Expedia', 'viajes'],
  ['aeromexico', 'Aeroméxico', 'viajes'],
  ['volaris', 'Volaris', 'viajes'],
  ['viva aerobus', 'Viva Aerobus', 'viajes'],
  ['vivaaerobus', 'Viva Aerobus', 'viajes'],
  ['avianca', 'Avianca', 'viajes'],
  ['latam', 'LATAM', 'viajes'],
  ['iberia', 'Iberia', 'viajes'],
  ['ado', 'ADO', 'viajes'],
  ['farmacias guadalajara', 'Farmacias Guadalajara', 'salud'],
  ['farmacia', 'Farmacia', 'salud'],
  ['similares', 'Farmacias Similares', 'salud'],
  ['benavides', 'Farmacias Benavides', 'salud'],
  ['petco', 'Petco', 'mascotas'],
  ['gnp', 'GNP Seguros', 'seguros'],
  ['axa', 'AXA', 'seguros'],
  ['mapfre', 'Mapfre', 'seguros'],
  ['qualitas', 'Quálitas', 'seguros'],
  ['sat', 'SAT', 'impuestos'],
  ['udemy', 'Udemy', 'educacion'],
  ['coursera', 'Coursera', 'educacion'],
  ['platzi', 'Platzi', 'educacion'],
  ['duolingo', 'Duolingo', 'suscripciones'],
]

/** Plain words people type → category id. */
export const KEYWORDS: [string, string][] = [
  ['renta', 'vivienda'], ['alquiler', 'vivienda'], ['arriendo', 'vivienda'], ['hipoteca', 'vivienda'], ['mantenimiento', 'vivienda'],
  ['predial', 'vivienda'], ['condominio', 'vivienda'], ['administracion', 'vivienda'], ['muebles', 'vivienda'],
  ['luz', 'servicios'], ['agua', 'servicios'], ['gas', 'servicios'], ['internet', 'servicios'], ['telefono', 'servicios'],
  ['celular', 'servicios'], ['electricidad', 'servicios'], ['recarga', 'servicios'], ['cable', 'servicios'],
  ['super', 'super'], ['supermercado', 'super'], ['mercado', 'super'], ['despensa', 'super'], ['abarrotes', 'super'],
  ['verduras', 'super'], ['fruta', 'super'], ['frutas', 'super'], ['carniceria', 'super'], ['tienda', 'super'], ['tortillas', 'super'],
  ['taxi', 'transporte'], ['metro', 'transporte'], ['metrobus', 'transporte'], ['bus', 'transporte'], ['camion', 'transporte'],
  ['gasolina', 'transporte'], ['nafta', 'transporte'], ['combustible', 'transporte'], ['estacionamiento', 'transporte'],
  ['parking', 'transporte'], ['caseta', 'transporte'], ['peaje', 'transporte'], ['tren', 'transporte'], ['mecanico', 'transporte'],
  ['llantas', 'transporte'], ['verificacion', 'transporte'], ['pasaje', 'transporte'],
  ['doctor', 'salud'], ['medico', 'salud'], ['consulta', 'salud'], ['medicina', 'salud'], ['medicinas', 'salud'],
  ['medicamento', 'salud'], ['dentista', 'salud'], ['hospital', 'salud'], ['laboratorio', 'salud'], ['terapia', 'salud'],
  ['psicologo', 'salud'], ['lentes', 'salud'], ['optica', 'salud'],
  ['seguro', 'seguros'], ['poliza', 'seguros'],
  ['colegiatura', 'educacion'], ['escuela', 'educacion'], ['universidad', 'educacion'], ['curso', 'educacion'],
  ['libro', 'educacion'], ['libros', 'educacion'], ['clases', 'educacion'], ['utiles', 'educacion'],
  ['hijos', 'familia'], ['guarderia', 'familia'], ['ninera', 'familia'], ['panales', 'familia'], ['juguetes', 'familia'],
  ['restaurante', 'restaurantes'], ['comida', 'restaurantes'], ['cena', 'restaurantes'], ['almuerzo', 'restaurantes'],
  ['desayuno', 'restaurantes'], ['tacos', 'restaurantes'], ['pizza', 'restaurantes'], ['sushi', 'restaurantes'],
  ['hamburguesa', 'restaurantes'], ['hamburguesas', 'restaurantes'], ['comida rapida', 'restaurantes'], ['pollo', 'restaurantes'],
  ['cafe', 'cafe'], ['cafeteria', 'cafe'], ['pan', 'cafe'], ['panaderia', 'cafe'], ['antojo', 'cafe'], ['snack', 'cafe'],
  ['helado', 'cafe'], ['postre', 'cafe'], ['dulces', 'cafe'], ['refresco', 'cafe'],
  ['ropa', 'compras'], ['zapatos', 'compras'], ['tenis', 'compras'], ['playera', 'compras'], ['electronica', 'compras'],
  ['audifonos', 'compras'], ['regalo', 'regalos'], ['regalos', 'regalos'], ['cumpleanos', 'regalos'], ['donacion', 'regalos'],
  ['suscripcion', 'suscripciones'], ['membresia', 'suscripciones'],
  ['cine', 'ocio'], ['concierto', 'ocio'], ['boletos', 'ocio'], ['teatro', 'ocio'], ['bar', 'ocio'], ['cerveza', 'ocio'],
  ['cervezas', 'ocio'], ['fiesta', 'ocio'], ['antro', 'ocio'], ['juego', 'ocio'], ['videojuego', 'ocio'], ['museo', 'ocio'],
  ['vuelo', 'viajes'], ['hotel', 'viajes'], ['hostal', 'viajes'], ['viaje', 'viajes'], ['vacaciones', 'viajes'], ['avion', 'viajes'],
  ['peluqueria', 'cuidado'], ['barberia', 'cuidado'], ['corte', 'cuidado'], ['salon', 'cuidado'], ['unas', 'cuidado'],
  ['spa', 'cuidado'], ['gym', 'cuidado'], ['gimnasio', 'cuidado'], ['cosmeticos', 'cuidado'], ['perfume', 'cuidado'],
  ['veterinario', 'mascotas'], ['croquetas', 'mascotas'], ['mascota', 'mascotas'], ['perro', 'mascotas'], ['gato', 'mascotas'],
  ['comision', 'comisiones'], ['intereses', 'comisiones'], ['anualidad', 'comisiones'], ['multa', 'comisiones'],
  ['impuesto', 'impuestos'], ['impuestos', 'impuestos'], ['hacienda', 'impuestos'], ['tenencia', 'impuestos'], ['isr', 'impuestos'],
  ['ahorro', 'ahorro'], ['inversion', 'ahorro'], ['cetes', 'ahorro'],
  ['nomina', 'salario'], ['salario', 'salario'], ['sueldo', 'salario'], ['quincena', 'salario'], ['aguinaldo', 'salario'],
  ['freelance', 'negocio'], ['cliente', 'negocio'], ['factura', 'negocio'], ['honorarios', 'negocio'], ['venta', 'negocio'],
  ['ventas', 'negocio'], ['dividendos', 'inversiones'], ['rendimiento', 'inversiones'], ['rendimientos', 'inversiones'],
  ['reembolso', 'reembolsos'], ['devolucion', 'reembolsos'], ['cashback', 'reembolsos'], ['reintegro', 'reembolsos'],
]

/** Rough scale of everyday prices against MXN, for example data in other currencies. */
export const PRICE_SCALE: Record<string, number> = {
  MXN: 1, USD: 0.06, EUR: 0.055, COP: 230, ARS: 60, CLP: 55, PEN: 0.21, UYU: 2.4, BOB: 0.4, PYG: 440, GTQ: 0.45,
  CRC: 30, DOP: 3.5, HNL: 1.5, NIO: 2.1, PAB: 0.06, VES: 2.5, BRL: 0.32, CAD: 0.08, GBP: 0.047, CHF: 0.052, JPY: 9,
}
