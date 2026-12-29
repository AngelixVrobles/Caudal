import { ArrowLeftRight, HandCoins, Scale, Repeat } from 'lucide-react'
import type { Tx } from '../data/types'
import type { Ctx } from '../engine/finance'
import { fmtRelDay } from '../lib/dates'
import { Money } from './Money'
import { Tile } from './bits'

/** What a transaction is called and how it is drawn, in one place. */
export function txLook(ctx: Ctx, t: Tx): { title: string; sub: string; icon: string; color: string } {
  const acc = ctx.acc.get(t.accountId)
  if (t.type === 'transfer') {
    const to = t.toAccountId ? ctx.acc.get(t.toAccountId) : undefined
    return { title: t.payee || 'Transferencia', sub: `${acc?.name ?? 'Cuenta'} → ${to?.name ?? 'Cuenta'}`, icon: 'transfer', color: 'gray' }
  }
  if (t.type === 'adjust') {
    if (ctx.owed.has(t.id)) return { title: t.payee || 'Me deben', sub: ['Me deben', acc?.name].filter(Boolean).join(' · '), icon: 'owed', color: 'gray' }
    return { title: t.payee || 'Ajuste de saldo', sub: acc?.name ?? '', icon: 'adjust', color: 'gray' }
  }
  if (t.splits?.length) return { title: t.payee, sub: `Dividido en ${t.splits.length} · ${acc?.name ?? ''}`, icon: 'Receipt', color: 'gray' }
  const cat = t.categoryId ? ctx.cat.get(t.categoryId) : undefined
  return {
    title: t.payee || cat?.name || (t.type === 'income' ? 'Ingreso' : 'Gasto'),
    sub: [cat?.name ?? 'Sin categoría', acc?.name].filter(Boolean).join(' · '),
    icon: cat?.icon ?? 'CircleDashed',
    color: cat?.color ?? 'gray',
  }
}

function TxIcon({ icon, color }: { icon: string; color: string }) {
  if (icon === 'transfer' || icon === 'adjust' || icon === 'owed') {
    const C = icon === 'transfer' ? ArrowLeftRight : icon === 'owed' ? HandCoins : Scale
    return (
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-raised text-mute" aria-hidden="true">
        <C size={19} />
      </span>
    )
  }
  return <Tile icon={icon} color={color} />
}

export function TxRow({ t, ctx, onOpen, showDate = false }: { t: Tx; ctx: Ctx; onOpen: (t: Tx) => void; showDate?: boolean }) {
  const look = txLook(ctx, t)
  const acc = ctx.acc.get(t.accountId)
  const signed = t.type === 'expense' ? -t.amount : t.amount
  return (
    <li>
      <button type="button" className="row-btn" onClick={() => onOpen(t)}>
        <TxIcon icon={look.icon} color={look.color} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 font-medium">
            <span className="line-clamp-2 wrap-break-word">{look.title}</span>
            {t.recurringId ? <Repeat size={13} className="shrink-0 text-faint" aria-label="Recurrente" /> : null}
          </span>
          <span className="block truncate text-[13px] text-mute">
            {showDate ? `${fmtRelDay(t.date, ctx.s.locale, ctx.today)} · ` : ''}
            {look.sub}
          </span>
        </span>
        <span className="text-right">
          <Money
            cents={signed}
            currency={acc?.currency}
            sign={t.type === 'income'}
            className={`font-semibold ${t.type === 'income' ? 'text-pos' : t.type === 'transfer' ? 'text-mute' : ''}`}
          />
          {t.months && t.months > 1 ? <span className="block text-[12px] text-faint">{t.months} cuotas</span> : t.tags?.length ? <span className="block text-[12px] text-faint">#{t.tags[0]}</span> : null}
        </span>
      </button>
    </li>
  )
}
