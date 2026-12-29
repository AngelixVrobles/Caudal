import {
  House, Zap, ShoppingCart, Car, HeartPulse, Shield, GraduationCap, UtensilsCrossed, Coffee, ShoppingBag, Repeat, Ticket,
  Plane, Sparkles, PawPrint, Gift, Users, Percent, Receipt, CircleDashed, PiggyBank, Briefcase, Laptop, TrendingUp,
  TrendingDown, Undo2, Coins, Wallet, Landmark, CreditCard, Banknote, Smartphone, Bitcoin, Building2, Fuel, Bus, Baby,
  Dumbbell, Shirt, Wifi, Droplets, Flame, Music, Gamepad2, BookOpen, Wrench, Stethoscope, Pill, Umbrella, Target,
  Mountain, Bike, Train, Film, Tv, Phone, Hammer, Scissors, Palette, Heart, Star, Trophy, Rocket, Sun, Flower2, Dog,
  Cat, Beer, Wine, Pizza, Apple, Salad, CakeSlice, HandCoins, Store, Package, Truck, Headphones, Leaf, MapPin,
  TriangleAlert, CircleAlert, Gauge, CalendarClock, BadgePercent, Hourglass, Copy, Tags, CircleCheck, Lightbulb, Info,
  Egg, Bird, Drumstick, TreePalm, Sprout, Wheat, Tractor, Fish, ShoppingBasket, Globe, CodeXml, Monitor, Megaphone,
  Camera, Paintbrush, Handshake, CalendarCheck,
  type LucideIcon,
} from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  House, Zap, ShoppingCart, Car, HeartPulse, Shield, GraduationCap, UtensilsCrossed, Coffee, ShoppingBag, Repeat, Ticket,
  Plane, Sparkles, PawPrint, Gift, Users, Percent, Receipt, CircleDashed, PiggyBank, Briefcase, Laptop, TrendingUp,
  TrendingDown, Undo2, Coins, Wallet, Landmark, CreditCard, Banknote, Smartphone, Bitcoin, Building2, Fuel, Bus, Baby,
  Dumbbell, Shirt, Wifi, Droplets, Flame, Music, Gamepad2, BookOpen, Wrench, Stethoscope, Pill, Umbrella, Target,
  Mountain, Bike, Train, Film, Tv, Phone, Hammer, Scissors, Palette, Heart, Star, Trophy, Rocket, Sun, Flower2, Dog,
  Cat, Beer, Wine, Pizza, Apple, Salad, CakeSlice, HandCoins, Store, Package, Truck, Headphones, Leaf, MapPin,
  TriangleAlert, CircleAlert, Gauge, CalendarClock, BadgePercent, Hourglass, Copy, Tags, CircleCheck, Lightbulb, Info,
  Egg, Bird, Drumstick, TreePalm, Sprout, Wheat, Tractor, Fish, ShoppingBasket, Globe, CodeXml, Monitor, Megaphone,
  Camera, Paintbrush, Handshake, CalendarCheck,
}

/** Icons a person can pick for categories, accounts, goals and businesses, with the name a screen reader says. */
export const ICON_LABEL: Record<string, string> = {
  House: 'Casa', Zap: 'Electricidad', Wifi: 'Internet', Droplets: 'Agua', Flame: 'Gas', ShoppingCart: 'Carrito de compras',
  Store: 'Tienda', ShoppingBasket: 'Canasta', Car: 'Carro', Fuel: 'Combustible', Bus: 'Guagua', Train: 'Tren', Bike: 'Bicicleta',
  Plane: 'Avión', HeartPulse: 'Salud', Stethoscope: 'Médico', Pill: 'Medicinas', Shield: 'Seguro', GraduationCap: 'Graduación',
  BookOpen: 'Libro', Users: 'Personas', Baby: 'Bebé', UtensilsCrossed: 'Restaurante', Pizza: 'Pizza', Coffee: 'Café',
  Beer: 'Cerveza', Wine: 'Vino', CakeSlice: 'Bizcocho', ShoppingBag: 'Bolsa de compras', Shirt: 'Ropa', Package: 'Paquete',
  Repeat: 'Repetir', Tv: 'Televisión', Music: 'Música', Gamepad2: 'Videojuegos', Film: 'Cine', Ticket: 'Boleto',
  Sparkles: 'Brillo', Scissors: 'Tijeras', Dumbbell: 'Gimnasio', PawPrint: 'Mascota', Dog: 'Perro', Cat: 'Gato',
  Gift: 'Regalo', Heart: 'Corazón', Percent: 'Porcentaje', Receipt: 'Factura', Wrench: 'Llave', Hammer: 'Martillo',
  Phone: 'Teléfono', Smartphone: 'Celular', Laptop: 'Computadora', Monitor: 'Pantalla', Globe: 'Página web',
  CodeXml: 'Código', Headphones: 'Audífonos', Camera: 'Cámara', Paintbrush: 'Pincel', Megaphone: 'Megáfono',
  Briefcase: 'Maletín', Handshake: 'Trato', TrendingUp: 'Inversión', Coins: 'Monedas', PiggyBank: 'Alcancía',
  Wallet: 'Cartera', Landmark: 'Banco', CreditCard: 'Tarjeta', Banknote: 'Billete', HandCoins: 'Mano con monedas',
  Bitcoin: 'Bitcoin', Building2: 'Edificio', Umbrella: 'Paraguas', Target: 'Diana', Mountain: 'Montaña', Trophy: 'Trofeo',
  Rocket: 'Cohete', Star: 'Estrella', Sun: 'Sol', Leaf: 'Hoja', Flower2: 'Flor', Sprout: 'Siembra', Wheat: 'Cosecha',
  Tractor: 'Tractor', TreePalm: 'Mata de coco', Bird: 'Ave', Egg: 'Huevo', Drumstick: 'Pollo', Fish: 'Pescado',
  MapPin: 'Ubicación', Truck: 'Camión', CircleDashed: 'Sin ícono',
}

export const PICKABLE = [
  'House', 'Zap', 'Wifi', 'Droplets', 'Flame', 'ShoppingCart', 'Store', 'ShoppingBasket', 'Car', 'Fuel', 'Bus', 'Train', 'Bike',
  'Plane', 'HeartPulse', 'Stethoscope', 'Pill', 'Shield', 'GraduationCap', 'BookOpen', 'Users', 'Baby', 'UtensilsCrossed',
  'Pizza', 'Coffee', 'Beer', 'Wine', 'CakeSlice', 'ShoppingBag', 'Shirt', 'Package', 'Repeat', 'Tv', 'Music', 'Gamepad2',
  'Film', 'Ticket', 'Sparkles', 'Scissors', 'Dumbbell', 'PawPrint', 'Dog', 'Cat', 'Gift', 'Heart', 'Percent', 'Receipt',
  'Wrench', 'Hammer', 'Phone', 'Smartphone', 'Laptop', 'Monitor', 'Globe', 'CodeXml', 'Headphones', 'Camera', 'Paintbrush',
  'Megaphone', 'Briefcase', 'Handshake', 'TrendingUp', 'Coins', 'PiggyBank', 'Wallet', 'Landmark', 'CreditCard', 'Banknote',
  'HandCoins', 'Bitcoin', 'Building2', 'Umbrella', 'Target', 'Mountain', 'Trophy', 'Rocket', 'Star', 'Sun', 'Leaf',
  'Flower2', 'Sprout', 'Wheat', 'Tractor', 'TreePalm', 'Bird', 'Egg', 'Drumstick', 'Fish', 'MapPin', 'Truck', 'CircleDashed',
]

export function Icon({ name, size = 20, className, strokeWidth = 1.9 }: { name: string; size?: number; className?: string; strokeWidth?: number }) {
  const C = ICONS[name] ?? CircleDashed
  return <C size={size} className={className} strokeWidth={strokeWidth} aria-hidden="true" />
}
