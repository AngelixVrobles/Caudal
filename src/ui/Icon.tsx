import {
  House, Zap, ShoppingCart, Car, HeartPulse, Shield, GraduationCap, UtensilsCrossed, Coffee, ShoppingBag, Repeat, Ticket,
  Plane, Sparkles, PawPrint, Gift, Users, Percent, Receipt, CircleDashed, PiggyBank, Briefcase, Laptop, TrendingUp,
  TrendingDown, Undo2, Coins, Wallet, Landmark, CreditCard, Banknote, Smartphone, Bitcoin, Building2, Fuel, Bus, Baby,
  Dumbbell, Shirt, Wifi, Droplets, Flame, Music, Gamepad2, BookOpen, Wrench, Stethoscope, Pill, Umbrella, Target,
  Mountain, Bike, Train, Film, Tv, Phone, Hammer, Scissors, Palette, Heart, Star, Trophy, Rocket, Sun, Flower2, Dog,
  Cat, Beer, Wine, Pizza, Apple, Salad, CakeSlice, HandCoins, Store, Package, Truck, Headphones, Leaf, MapPin,
  TriangleAlert, CircleAlert, Gauge, CalendarClock, BadgePercent, Hourglass, Copy, Tags, CircleCheck, Lightbulb, Info,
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
}

/** Icons a person can pick for categories, accounts and goals. */
export const PICKABLE = [
  'House', 'Zap', 'Wifi', 'Droplets', 'Flame', 'ShoppingCart', 'Store', 'Car', 'Fuel', 'Bus', 'Train', 'Bike', 'Plane',
  'HeartPulse', 'Stethoscope', 'Pill', 'Shield', 'GraduationCap', 'BookOpen', 'Users', 'Baby', 'UtensilsCrossed', 'Pizza',
  'Coffee', 'Beer', 'Wine', 'CakeSlice', 'ShoppingBag', 'Shirt', 'Package', 'Repeat', 'Tv', 'Music', 'Gamepad2', 'Film',
  'Ticket', 'Sparkles', 'Scissors', 'Dumbbell', 'PawPrint', 'Dog', 'Cat', 'Gift', 'Heart', 'Percent', 'Receipt', 'Wrench',
  'Hammer', 'Phone', 'Smartphone', 'Laptop', 'Headphones', 'Briefcase', 'TrendingUp', 'Coins', 'PiggyBank', 'Wallet',
  'Landmark', 'CreditCard', 'Banknote', 'HandCoins', 'Bitcoin', 'Building2', 'Umbrella', 'Target', 'Mountain', 'Trophy',
  'Rocket', 'Star', 'Sun', 'Leaf', 'Flower2', 'MapPin', 'Truck', 'CircleDashed',
]

export function Icon({ name, size = 20, className, strokeWidth = 1.9 }: { name: string; size?: number; className?: string; strokeWidth?: number }) {
  const C = ICONS[name] ?? CircleDashed
  return <C size={size} className={className} strokeWidth={strokeWidth} aria-hidden="true" />
}
