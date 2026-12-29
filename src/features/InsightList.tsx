import { X } from 'lucide-react'
import type { AppData } from '../data/types'
import type { Insight } from '../engine/insights'
import { store, useData } from '../data/store'
import { go, goTo, openSheet, showTxs, type Route } from '../app/state'
import { Money } from '../ui/Money'
import { Icon } from '../ui/Icon'
import { ROUTES } from '../app/state'

const TONE: Record<Insight['tone'], { bg: string; fg: string; label: string }> = {
  bad: { bg: 'color-mix(in oklab, var(--c-neg) 16%, transparent)', fg: 'var(--c-neg)', label: 'Alerta' },
  warn: { bg: 'color-mix(in oklab, var(--c-warn) 16%, transparent)', fg: 'var(--c-warn)', label: 'Atención' },
  good: { bg: 'color-mix(in oklab, var(--c-pos) 16%, transparent)', fg: 'var(--c-pos)', label: 'Bien' },
  info: { bg: 'color-mix(in oklab, #3d5cf5 20%, transparent)', fg: 'var(--c-link)', label: 'Dato' },
}

/** "{a} de {b}" with each placeholder as a formatted, privacy-aware amount. */
export function MoneyText({ text, money, currency }: { text: string; money?: Record<string, number>; currency?: Insight['currency'] }) {
  if (!money) return <>{text}</>
  const parts = text.split(/(\{[a-z]\})/)
  return (
    <>
      {parts.map((p, i) => {
        const m = /^\{([a-z])\}$/.exec(p)
        if (m && money[m[1]] !== undefined) return <Money key={i} cents={money[m[1]]} currency={typeof currency === 'string' ? currency : currency?.[m[1]]} className="font-semibold text-ink" />
        return <span key={i}>{p}</span>
      })}
    </>
  )
}

function act(i: Insight, data: AppData) {
  const [kind, a] = i.id.split(':')
  if (kind === 'cards-start') return openSheet({ kind: 'account', draft: { type: 'credit' } })
  if (kind === 'uncat') return showTxs({ uncategorized: true })
  if (kind === 'spike' && a) return showTxs({ categoryId: a })
  const card = kind.startsWith('card-') ? data.accounts.find((x) => x.id === a) : undefined
  if (card) {
    if (kind === 'card-setup') return openSheet({ kind: 'account', account: card })
    if (kind === 'card-late' || kind === 'card-today' || kind === 'card-soon') return openSheet({ kind: 'cardPay', account: card })
    return goTo('tarjetas', `tarjeta-${card.cardOf ?? card.id}`)
  }
  const to = i.action?.to as Route | undefined
  if (to && (ROUTES as readonly string[]).includes(to)) go(to)
}

export function InsightList({ items, max = 3 }: { items: Insight[]; max?: number }) {
  const data = useData()
  const dismiss = (id: string) => {
    if (!data.settings) return
    const d = { ...(data.settings.dismissed ?? {}) }
    // Keep the list small: drop entries older than 120 days.
    const cutoff = Date.now() - 120 * 86_400_000
    for (const k of Object.keys(d)) if (d[k] < cutoff) delete d[k]
    d[id] = Date.now()
    store.saveSettings({ ...data.settings, dismissed: d })
  }
  if (!items.length) return null
  return (
    <ul className="flex flex-col gap-2">
      {items.slice(0, max).map((i) => {
        const t = TONE[i.tone]
        return (
          <li key={i.id} className="anim-rise flex items-start gap-3 rounded-[20px] bg-surface p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full" style={{ background: t.bg, color: t.fg }} aria-hidden="true">
              <Icon name={i.icon} size={19} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-snug">
                <span className="sr-only">{t.label}: </span>
                {i.title}
              </p>
              <p className="mt-0.5 text-sm text-mute">
                <MoneyText text={i.body} money={i.money} currency={i.currency} />
              </p>
              {i.action ? (
                <button type="button" className="link mt-1.5 inline-flex min-h-[32px] items-center text-sm" onClick={() => act(i, data)}>
                  {i.action.label}
                </button>
              ) : null}
            </div>
            <button type="button" className="icon-btn -mr-2 -mt-2 h-10 w-10 shrink-0 text-faint" onClick={() => dismiss(i.id)} aria-label={`Descartar: ${i.title}`}>
              <X size={17} aria-hidden="true" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
