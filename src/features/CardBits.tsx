// How a card stands, in words: the same everywhere a card is shown.
import { CalendarClock, CircleAlert, CircleCheck, Clock, TriangleAlert } from 'lucide-react'
import { useDerived } from '../app/state'
import { diffDays } from '../lib/dates'
import type { CardState } from '../engine/cards'

/** "Vence en 3 días", "Vence hoy", "Corte pagado"… Never that they did not pay: only that no payment is written down. */
export function CardBadge({ c }: { c: CardState }) {
  const { today } = useDerived()
  const n = c.due ? diffDays(c.due, today) : 0
  const [tone, I, text] = (
    {
      setup: ['', CalendarClock, 'Faltan sus fechas'],
      clear: ['badge-pos', CircleCheck, 'Nada que pagar'],
      paid: ['badge-pos', CircleCheck, 'Corte pagado'],
      open: ['', Clock, `Vence en ${n} días`],
      soon: ['badge-warn', Clock, n === 1 ? 'Vence mañana' : `Vence en ${n} días`],
      today: ['badge-warn', CircleAlert, 'Vence hoy'],
      late: ['badge-neg', CircleAlert, n === -1 ? 'Venció ayer' : `Venció hace ${-n} días`],
      financed: ['badge-warn', TriangleAlert, 'Genera intereses'],
    } as const
  )[c.status]
  return (
    <span className={`badge ${tone}`}>
      <I size={12} aria-hidden="true" /> {text}
    </span>
  )
}
