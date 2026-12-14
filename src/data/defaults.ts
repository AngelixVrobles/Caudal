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
/** Short names for meta lines, where the long label would be cut. */
export const FREQ_SHORT: Record<Freq, string> = {
  weekly: 'Semanal',
  biweekly: 'Cada 2 semanas',
  semimonthly: 'Quincenal',
  monthly: 'Mensual',
  bimonthly: 'Cada 2 meses',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  yearly: 'Anual',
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

/** Countries offered at sign-up and in Settings. República Dominicana first: it is the home market. */
export const REGIONS: { locale: string; label: string; currency: string }[] = [
  { locale: 'es-DO', label: 'República Dominicana', currency: 'DOP' },
  { locale: 'es-US', label: 'Estados Unidos', currency: 'USD' },
  { locale: 'es-PR', label: 'Puerto Rico', currency: 'USD' },
  { locale: 'es-ES', label: 'España', currency: 'EUR' },
  { locale: 'es-MX', label: 'México', currency: 'MXN' },
  { locale: 'es-CO', label: 'Colombia', currency: 'COP' },
  { locale: 'es-AR', label: 'Argentina', currency: 'ARS' },
  { locale: 'es-CL', label: 'Chile', currency: 'CLP' },
  { locale: 'es-PE', label: 'Perú', currency: 'PEN' },
  { locale: 'es-UY', label: 'Uruguay', currency: 'UYU' },
  { locale: 'es-EC', label: 'Ecuador', currency: 'USD' },
  { locale: 'es-GT', label: 'Guatemala', currency: 'GTQ' },
  { locale: 'es-CR', label: 'Costa Rica', currency: 'CRC' },
  { locale: 'es-BO', label: 'Bolivia', currency: 'BOB' },
  { locale: 'es-PY', label: 'Paraguay', currency: 'PYG' },
  { locale: 'es-PA', label: 'Panamá', currency: 'PAB' },
  { locale: 'es-HN', label: 'Honduras', currency: 'HNL' },
  { locale: 'es-NI', label: 'Nicaragua', currency: 'NIO' },
  { locale: 'es-VE', label: 'Venezuela', currency: 'VES' },
]

export const HOME = { locale: 'es-DO', currency: 'DOP' }

/** Country and currency to start with: the device's time zone first, then its language, else RD. */
export function localeGuess(): { locale: string; currency: string } {
  let zone = ''
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  } catch {
    zone = ''
  }
  if (zone === 'America/Santo_Domingo') return HOME
  const langs = (navigator.languages?.length ? navigator.languages : [navigator.language || '']).map((l) => l || '')
  const map: Record<string, string> = {
    DO: 'DOP', US: 'USD', PR: 'USD', ES: 'EUR', MX: 'MXN', CO: 'COP', AR: 'ARS', CL: 'CLP', PE: 'PEN', UY: 'UYU', BO: 'BOB',
    PY: 'PYG', GT: 'GTQ', CR: 'CRC', HN: 'HNL', NI: 'NIO', PA: 'PAB', VE: 'VES', EC: 'USD', SV: 'USD',
  }
  for (const l of langs) {
    const m = /^es-([A-Z]{2})$/i.exec(l)
    if (m) {
      const cc = m[1].toUpperCase()
      return { locale: `es-${cc}`, currency: map[cc] ?? 'USD' }
    }
  }
  return HOME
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

// --- Merchant and keyword knowledge (República Dominicana first, plus international brands) ---------

/** [pattern (normalized), display name, category id]. Matched in order: the more specific pattern first. */
export const MERCHANTS: [string, string, string][] = [
  // Delivery and restaurants
  ['pedidos ya', 'PedidosYa', 'restaurantes'],
  ['pedidosya', 'PedidosYa', 'restaurantes'],
  ['uber eats', 'Uber Eats', 'restaurantes'],
  ['pollo victorina', 'Pollo Victorina', 'restaurantes'],
  ['victorina', 'Pollo Victorina', 'restaurantes'],
  ['adrian tropical', 'Adrian Tropical', 'restaurantes'],
  ['pizzarelli', 'Pizzarelli', 'restaurantes'],
  ['mcdonalds', "McDonald's", 'restaurantes'],
  ['mc donalds', "McDonald's", 'restaurantes'],
  ['burger king', 'Burger King', 'restaurantes'],
  ['wendys', "Wendy's", 'restaurantes'],
  ['kfc', 'KFC', 'restaurantes'],
  ['pizza hut', 'Pizza Hut', 'restaurantes'],
  ['dominos', "Domino's", 'restaurantes'],
  ['papa johns', "Papa John's", 'restaurantes'],
  ['little caesars', 'Little Caesars', 'restaurantes'],
  ['taco bell', 'Taco Bell', 'restaurantes'],
  ['subway', 'Subway', 'restaurantes'],
  // Coffee and treats
  ['juan valdez', 'Juan Valdez', 'cafe'],
  ['cafe santo domingo', 'Café Santo Domingo', 'cafe'],
  ['krispy kreme', 'Krispy Kreme', 'cafe'],
  ['dunkin', "Dunkin'", 'cafe'],
  ['helados bon', 'Helados Bon', 'cafe'],
  ['starbucks', 'Starbucks', 'cafe'],
  // Transport and fuel
  ['caribe tours', 'Caribe Tours', 'transporte'],
  ['paso rapido', 'Paso Rápido', 'transporte'],
  ['uber', 'Uber', 'transporte'],
  ['indriver', 'inDrive', 'transporte'],
  ['indrive', 'inDrive', 'transporte'],
  ['omsa', 'OMSA', 'transporte'],
  ['shell', 'Shell', 'transporte'],
  ['texaco', 'Texaco', 'transporte'],
  ['sunix', 'Sunix', 'transporte'],
  ['totalenergies', 'TotalEnergies', 'transporte'],
  // Groceries
  ['supermercados nacional', 'Supermercado Nacional', 'super'],
  ['supermercado nacional', 'Supermercado Nacional', 'super'],
  ['la sirena', 'La Sirena', 'super'],
  ['sirena', 'La Sirena', 'super'],
  ['jumbo', 'Jumbo', 'super'],
  ['supermercados bravo', 'Bravo', 'super'],
  ['bravo', 'Bravo', 'super'],
  ['pricesmart', 'PriceSmart', 'super'],
  ['price smart', 'PriceSmart', 'super'],
  ['supermercado pola', 'Pola', 'super'],
  ['hipermercados ole', 'Olé', 'super'],
  ['carrefour', 'Carrefour', 'super'],
  // Subscriptions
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
  ['deezer', 'Deezer', 'suscripciones'],
  ['canva', 'Canva', 'suscripciones'],
  ['adobe', 'Adobe', 'suscripciones'],
  ['microsoft', 'Microsoft 365', 'suscripciones'],
  ['dropbox', 'Dropbox', 'suscripciones'],
  ['xbox', 'Xbox', 'suscripciones'],
  ['playstation', 'PlayStation', 'suscripciones'],
  ['nintendo', 'Nintendo', 'suscripciones'],
  ['duolingo', 'Duolingo', 'suscripciones'],
  // Shopping and the house
  ['plaza lama', 'Plaza Lama', 'compras'],
  ['ferreteria americana', 'Ferretería Americana', 'vivienda'],
  ['ferreteria ochoa', 'Ferretería Ochoa', 'vivienda'],
  ['amazon', 'Amazon', 'compras'],
  ['shein', 'Shein', 'compras'],
  ['temu', 'Temu', 'compras'],
  ['aliexpress', 'AliExpress', 'compras'],
  ['aeropost', 'Aeropost', 'compras'],
  ['zara', 'Zara', 'compras'],
  ['ikea', 'IKEA', 'compras'],
  // Phone, internet, power, water and gas
  ['altice', 'Altice', 'servicios'],
  ['claro', 'Claro', 'servicios'],
  ['edesur', 'Edesur', 'servicios'],
  ['edenorte', 'Edenorte', 'servicios'],
  ['edeeste', 'Edeeste', 'servicios'],
  ['caasd', 'CAASD', 'servicios'],
  ['coraasan', 'CORAASAN', 'servicios'],
  ['inapa', 'INAPA', 'servicios'],
  ['tropigas', 'Tropigas', 'servicios'],
  ['propagas', 'Propagas', 'servicios'],
  // Going out
  ['caribbean cinemas', 'Caribbean Cinemas', 'ocio'],
  ['palacio del cine', 'Palacio del Cine', 'ocio'],
  ['steam', 'Steam', 'ocio'],
  // Travel
  ['arajet', 'Arajet', 'viajes'],
  ['jetblue', 'JetBlue', 'viajes'],
  ['american airlines', 'American Airlines', 'viajes'],
  ['copa airlines', 'Copa Airlines', 'viajes'],
  ['air europa', 'Air Europa', 'viajes'],
  ['avianca', 'Avianca', 'viajes'],
  ['iberia', 'Iberia', 'viajes'],
  ['airbnb', 'Airbnb', 'viajes'],
  ['booking', 'Booking.com', 'viajes'],
  ['expedia', 'Expedia', 'viajes'],
  // Health and insurance
  ['farmacia carol', 'Farmacia Carol', 'salud'],
  ['farmacia los hidalgos', 'Farmacia Los Hidalgos', 'salud'],
  ['los hidalgos', 'Farmacia Los Hidalgos', 'salud'],
  ['farmax', 'Farmax', 'salud'],
  ['amadita', 'Laboratorio Amadita', 'salud'],
  ['farmacia', 'Farmacia', 'salud'],
  ['ars humano', 'ARS Humano', 'seguros'],
  ['ars universal', 'ARS Universal', 'seguros'],
  ['ars palic', 'ARS Palic', 'seguros'],
  ['seguros reservas', 'Seguros Reservas', 'seguros'],
  ['seguros universal', 'Seguros Universal', 'seguros'],
  ['la colonial', 'La Colonial', 'seguros'],
  ['mapfre', 'Mapfre', 'seguros'],
  // Taxes, learning, gyms
  ['dgii', 'DGII', 'impuestos'],
  ['udemy', 'Udemy', 'educacion'],
  ['coursera', 'Coursera', 'educacion'],
  ['platzi', 'Platzi', 'educacion'],
  ['smart fit', 'Smart Fit', 'cuidado'],
  ['smartfit', 'Smart Fit', 'cuidado'],
]

/** Plain words people type → category id. Checked in order; a word can point to an expense and an income category. */
export const KEYWORDS: [string, string][] = [
  ['alquiler', 'vivienda'], ['renta', 'vivienda'], ['hipoteca', 'vivienda'], ['mantenimiento', 'vivienda'], ['condominio', 'vivienda'],
  ['administracion', 'vivienda'], ['muebles', 'vivienda'], ['ferreteria', 'vivienda'], ['inversor', 'vivienda'], ['plomero', 'vivienda'],
  ['electricista', 'vivienda'],
  ['botellon', 'super'], ['botellones', 'super'],
  ['luz', 'servicios'], ['agua', 'servicios'], ['gas', 'servicios'], ['internet', 'servicios'], ['telefono', 'servicios'],
  ['celular', 'servicios'], ['electricidad', 'servicios'], ['recarga', 'servicios'], ['cable', 'servicios'], ['basura', 'servicios'],
  ['super', 'super'], ['supermercado', 'super'], ['colmado', 'super'], ['mercado', 'super'], ['verduras', 'super'], ['fruta', 'super'],
  ['frutas', 'super'], ['platano', 'super'], ['platanos', 'super'], ['arroz', 'super'], ['habichuelas', 'super'], ['huevos', 'super'],
  ['carniceria', 'super'], ['tienda', 'super'],
  ['pasaje aereo', 'viajes'],
  ['guagua', 'transporte'], ['concho', 'transporte'], ['motoconcho', 'transporte'], ['taxi', 'transporte'], ['metro', 'transporte'],
  ['teleferico', 'transporte'], ['bus', 'transporte'], ['pasaje', 'transporte'], ['gasolina', 'transporte'], ['gasoil', 'transporte'],
  ['combustible', 'transporte'], ['parqueo', 'transporte'], ['parking', 'transporte'], ['estacionamiento', 'transporte'],
  ['peaje', 'transporte'], ['mecanico', 'transporte'], ['gomeria', 'transporte'], ['gomero', 'transporte'], ['gomas', 'transporte'],
  ['car wash', 'transporte'], ['carwash', 'transporte'],
  ['doctor', 'salud'], ['medico', 'salud'], ['consulta', 'salud'], ['medicina', 'salud'], ['medicinas', 'salud'],
  ['medicamento', 'salud'], ['dentista', 'salud'], ['clinica', 'salud'], ['hospital', 'salud'], ['laboratorio', 'salud'],
  ['analisis', 'salud'], ['terapia', 'salud'], ['psicologo', 'salud'], ['lentes', 'salud'], ['optica', 'salud'],
  ['seguro', 'seguros'], ['poliza', 'seguros'], ['ars', 'seguros'],
  ['colegio', 'educacion'], ['escuela', 'educacion'], ['universidad', 'educacion'], ['inscripcion', 'educacion'], ['curso', 'educacion'],
  ['libro', 'educacion'], ['libros', 'educacion'], ['clases', 'educacion'], ['utiles', 'educacion'], ['uniformes', 'educacion'],
  ['hijos', 'familia'], ['guarderia', 'familia'], ['ninera', 'familia'], ['panales', 'familia'], ['juguetes', 'familia'],
  ['restaurante', 'restaurantes'], ['comida', 'restaurantes'], ['cena', 'restaurantes'], ['almuerzo', 'restaurantes'],
  ['desayuno', 'restaurantes'], ['pica pollo', 'restaurantes'], ['picapollo', 'restaurantes'], ['chimi', 'restaurantes'],
  ['yaroa', 'restaurantes'], ['mofongo', 'restaurantes'], ['pizza', 'restaurantes'], ['sushi', 'restaurantes'],
  ['hamburguesa', 'restaurantes'], ['hamburguesas', 'restaurantes'], ['comida rapida', 'restaurantes'], ['pollo', 'restaurantes'],
  ['cafe', 'cafe'], ['cafeteria', 'cafe'], ['pan', 'cafe'], ['panaderia', 'cafe'], ['reposteria', 'cafe'], ['antojo', 'cafe'],
  ['snack', 'cafe'], ['empanada', 'cafe'], ['empanadas', 'cafe'], ['pastelito', 'cafe'], ['pastelitos', 'cafe'], ['quipe', 'cafe'],
  ['quipes', 'cafe'], ['frio frio', 'cafe'], ['helado', 'cafe'], ['postre', 'cafe'], ['dulces', 'cafe'], ['jugo', 'cafe'],
  ['refresco', 'cafe'],
  ['ropa', 'compras'], ['zapatos', 'compras'], ['tenis', 'compras'], ['camisa', 'compras'], ['electronica', 'compras'],
  ['audifonos', 'compras'],
  ['regalo', 'regalos'], ['regalos', 'regalos'], ['cumpleanos', 'regalos'], ['donacion', 'regalos'], ['ofrenda', 'regalos'],
  ['diezmo', 'regalos'],
  ['suscripcion', 'suscripciones'], ['membresia', 'suscripciones'],
  ['cine', 'ocio'], ['concierto', 'ocio'], ['boletas', 'ocio'], ['boletos', 'ocio'], ['teatro', 'ocio'], ['bar', 'ocio'],
  ['drink', 'ocio'], ['cerveza', 'ocio'], ['cervezas', 'ocio'], ['presidente', 'ocio'], ['presidentes', 'ocio'],
  ['colmadon', 'ocio'], ['discoteca', 'ocio'], ['fiesta', 'ocio'], ['playa', 'ocio'], ['loteria', 'ocio'], ['juego', 'ocio'],
  ['videojuego', 'ocio'], ['museo', 'ocio'],
  ['vuelo', 'viajes'], ['hotel', 'viajes'], ['hostal', 'viajes'], ['viaje', 'viajes'], ['vacaciones', 'viajes'], ['avion', 'viajes'],
  ['pasaporte', 'viajes'], ['todo incluido', 'viajes'], ['resort', 'viajes'],
  ['peluqueria', 'cuidado'], ['barberia', 'cuidado'], ['salon', 'cuidado'], ['blower', 'cuidado'], ['corte', 'cuidado'],
  ['unas', 'cuidado'], ['spa', 'cuidado'], ['gym', 'cuidado'], ['gimnasio', 'cuidado'], ['cosmeticos', 'cuidado'], ['perfume', 'cuidado'],
  ['veterinario', 'mascotas'], ['veterinaria', 'mascotas'], ['mascota', 'mascotas'], ['perro', 'mascotas'], ['gato', 'mascotas'],
  ['croquetas', 'mascotas'],
  ['comision', 'comisiones'], ['intereses', 'comisiones'], ['mora', 'comisiones'], ['anualidad', 'comisiones'], ['multa', 'comisiones'],
  ['impuesto', 'impuestos'], ['impuestos', 'impuestos'], ['itbis', 'impuestos'], ['marbete', 'impuestos'], ['ipi', 'impuestos'],
  ['isr', 'impuestos'], ['hacienda', 'impuestos'],
  ['ahorro', 'ahorro'], ['inversion', 'ahorro'], ['certificado', 'ahorro'],
  ['nomina', 'salario'], ['salario', 'salario'], ['sueldo', 'salario'], ['quincena', 'salario'], ['regalia', 'salario'],
  ['bonificacion', 'salario'], ['aguinaldo', 'salario'],
  ['freelance', 'negocio'], ['cliente', 'negocio'], ['factura', 'negocio'], ['honorarios', 'negocio'], ['venta', 'negocio'],
  ['ventas', 'negocio'],
  ['dividendos', 'inversiones'], ['intereses', 'inversiones'], ['rendimiento', 'inversiones'], ['rendimientos', 'inversiones'],
  ['reembolso', 'reembolsos'], ['devolucion', 'reembolsos'], ['cashback', 'reembolsos'], ['reintegro', 'reembolsos'],
  ['remesa', 'otros_ingresos'], ['remesas', 'otros_ingresos'],
]

/** Rough scale of everyday prices against Dominican pesos, for example data in other currencies. */
export const PRICE_SCALE: Record<string, number> = {
  DOP: 1, USD: 0.016, EUR: 0.015, MXN: 0.29, COP: 66, ARS: 17, CLP: 15, PEN: 0.06, UYU: 0.69, BOB: 0.11, PYG: 126, GTQ: 0.13,
  CRC: 8.6, HNL: 0.43, NIO: 0.6, PAB: 0.016, VES: 0.71, BRL: 0.09, CAD: 0.023, GBP: 0.013, CHF: 0.015, JPY: 2.6,
}
