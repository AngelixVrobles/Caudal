import { useId, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, Calculator, CalendarCheck, Camera, ClipboardPaste, CornerDownLeft, CreditCard, Eye, EyeOff, FileSpreadsheet, HandCoins, Keyboard, Landmark, Maximize2, Minimize2, Moon, Plus, Repeat, Search, Store, Sun, Target, Zap } from 'lucide-react'
import type { Tx } from '../data/types'
import { store, useData, useSettings } from '../data/store'
import { closeSheets, go, openSheet, togglePrivacy, useDerived, useUI, type SheetState } from '../app/state'
import { NAV } from '../app/nav'
import { resolveMode } from '../app/theme'
import { Sheet } from '../ui/Sheet'
import { useMoney } from '../ui/Money'
import { fmtOn, fmtRelDay } from '../lib/dates'
import { norm } from '../lib/text'
import { feeWords, owedFees } from '../engine/clients'
import { isReady } from '../engine/entries'
import { leftOf } from '../engine/owed'
import { parseMany, type Parsed } from '../engine/parse'
import { canFullscreen, toggleFullscreen, useFullscreen } from './fullscreen'
import { useAI } from './ai'
import { saveEntries } from './quickSave'
import { WEB } from '../app/target'

interface Item {
  id: string
  group: string
  label: string
  hint?: string
  icon: ReactNode
  run: () => void
  keywords?: string
}

const ic = (C: typeof Search) => <C size={18} aria-hidden="true" />

/** Something new: the X comes back here, and once it is saved there is nothing left to do here. */
const start = (sheet: SheetState) => openSheet(sheet, closeSheets)

export function Palette({ onClose }: { onClose: () => void }) {
  const data = useData()
  const s = useSettings()
  const { ctx, today, cards } = useDerived()
  const { privacy } = useUI()
  const full = useFullscreen()
  const ai = useAI()
  const money = useMoney()
  const fid = useId()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)

  const nq = norm(q)
  const items: Item[] = []

  // 1. Natural-language quick add: "350 colmado ayer".
  const parsed = /\d/.test(q) ? parseMany(q, data, today).filter((p) => p.amount && (p.accountId || p.owed)) : []
  if (parsed.length && data.accounts.length) {
    const what = (p: Parsed) => {
      const amount = money(p.amount ?? 0, { currency: p.owed ? undefined : ctx.acc.get(p.accountId ?? '')?.currency })
      if (p.owed) return `${p.owed.person || 'Alguien'} te debe ${amount}${p.payee ? ` · ${p.payee}` : ''}`
      if (p.from) return `Pago de ${p.from} · ${amount}`
      return `${p.type === 'income' ? 'Ingreso' : p.type === 'transfer' ? 'Transferencia' : 'Gasto'} de ${amount} · ${p.payee || 'sin concepto'}`
    }
    const debts = parsed.some((p) => p.owed || p.from)
    const label = parsed.length === 1 ? what(parsed[0]) : `Agregar ${parsed.length} ${debts ? 'anotaciones' : 'movimientos'}`
    const hint = parsed
      .map((p) =>
        [
          p.owed ? 'Me deben' : p.from ? 'Baja lo que te debe' : p.type !== 'transfer' ? (ctx.cat.get(p.categoryId ?? '')?.name ?? 'Sin categoría') : null,
          [ctx.acc.get(p.accountId ?? '')?.name, p.type === 'transfer' ? ctx.acc.get(p.toAccountId ?? '')?.name : null].filter(Boolean).join(' → '),
          p.months ? `${p.months} cuotas` : null,
          p.owed?.due ? `Paga ${fmtOn(p.owed.due, s.locale, today)}` : null,
          fmtRelDay(p.date, s.locale, today),
        ]
          .filter(Boolean)
          .join(' · '),
      )
      .join('  |  ')
    // Something is missing, or needs a second look: the window for adding says what.
    const sure = parsed.every((p) => isReady(data, s, p) && !p.owing && !p.owed?.again)
    items.push({
      id: 'quick-add',
      group: 'Agregar al instante',
      label,
      hint,
      icon: ic(Zap),
      run: () => {
        if (!sure) return start({ kind: 'capture', text: q })
        saveEntries(data, s, today, parsed, 'quick')
        onClose()
      },
    })
    items.push({ id: 'quick-review', group: 'Agregar al instante', label: 'Revisar antes de guardar', icon: ic(CornerDownLeft), run: () => start({ kind: 'capture', text: q }) })
  }

  // 2. Actions.
  const mode = resolveMode(s.theme)
  const actions: Item[] = [
    { id: 'a-new', group: 'Acciones', label: 'Agregar movimiento', hint: 'N', icon: ic(Plus), run: () => start({ kind: 'capture' }), keywords: 'nuevo gasto ingreso capturar' },
    // Reading a photo or a bank text takes the AI.
    ...(ai.offer
      ? [
          { id: 'a-photo', group: 'Acciones', label: 'Escanear factura', icon: ic(Camera), run: () => start({ kind: 'capture', mode: 'photo' }), keywords: 'foto recibo factura ticket' },
          { id: 'a-paste', group: 'Acciones', label: 'Pegar movimientos del banco', icon: ic(ClipboardPaste), run: () => start({ kind: 'capture', mode: 'paste' }), keywords: 'sms notificacion estado de cuenta' },
        ]
      : []),
    { id: 'a-transfer', group: 'Acciones', label: 'Transferencia entre cuentas', icon: ic(ArrowLeftRight), run: () => start({ kind: 'tx', draft: { type: 'transfer' } }), keywords: 'mover pasar dinero' },
    { id: 'a-sim', group: 'Acciones', label: '¿Me alcanza?', hint: 'Simular una compra', icon: ic(Calculator), run: () => openSheet({ kind: 'simulate' }), keywords: 'simular comprar cuotas sin intereses credito' },
    { id: 'a-csv', group: 'Acciones', label: 'Importar CSV del banco', icon: ic(FileSpreadsheet), run: () => start({ kind: 'csv' }), keywords: 'excel archivo' },
    { id: 'a-goal', group: 'Acciones', label: 'Nueva meta de ahorro', icon: ic(Target), run: () => start({ kind: 'goal' }), keywords: 'ahorrar objetivo' },
    ...(cards.some((c) => c.debt > 0)
      ? [{ id: 'a-pay', group: 'Acciones', label: 'Anotar pago de tarjeta', icon: ic(CreditCard), run: () => start({ kind: 'cardPay', account: (cards.find((c) => c.debt > 0) ?? cards[0]).account }), keywords: 'pagar pague abonar visa mastercard credito minimo corte' }]
      : []),
    { id: 'a-card', group: 'Acciones', label: 'Nueva tarjeta de crédito', icon: ic(CreditCard), run: () => start({ kind: 'account', draft: { type: 'credit' } }), keywords: 'agregar visa mastercard banco corte limite' },
    { id: 'a-acc', group: 'Acciones', label: 'Nueva cuenta', icon: ic(Landmark), run: () => start({ kind: 'account' }), keywords: 'banco tarjeta efectivo' },
    { id: 'a-rec', group: 'Acciones', label: 'Nuevo pago fijo o suscripción', icon: ic(Repeat), run: () => start({ kind: 'recurring' }), keywords: 'recurrente netflix alquiler renta' },
    { id: 'a-biz', group: 'Acciones', label: 'Nuevo negocio', icon: ic(Store), run: () => start({ kind: 'business' }), keywords: 'empresa emprendimiento venta colmado ganancia' },
    { id: 'a-client', group: 'Acciones', label: 'Nuevo cliente de mensualidad', icon: ic(CalendarCheck), run: () => start({ kind: 'client' }), keywords: 'cobrar mensual cuota pagina web hosting iguala inquilino' },
    { id: 'a-owed', group: 'Acciones', label: 'Anotar quién me debe', icon: ic(HandCoins), run: () => start({ kind: 'owed' }), keywords: 'me deben prestamo prestar fiado cobrar cuenta por cobrar credito' },
    { id: 'a-priv', group: 'Acciones', label: privacy ? 'Mostrar montos' : 'Ocultar montos', hint: 'P', icon: privacy ? ic(Eye) : ic(EyeOff), run: () => (togglePrivacy(), onClose()), keywords: 'privacidad modo privado' },
    {
      id: 'a-theme',
      group: 'Acciones',
      label: mode === 'dark' ? 'Usar tema claro' : 'Usar tema oscuro',
      icon: mode === 'dark' ? ic(Sun) : ic(Moon),
      run: () => {
        if (data.settings) store.saveSettings({ ...data.settings, theme: mode === 'dark' ? 'light' : 'dark' })
        onClose()
      },
      keywords: 'apariencia modo oscuro claro',
    },
    { id: 'a-keys', group: 'Acciones', label: 'Atajos de teclado', hint: '?', icon: ic(Keyboard), run: () => openSheet({ kind: 'shortcuts' }) },
    ...(canFullscreen()
      ? [
          {
            id: 'a-full',
            group: 'Acciones',
            label: full ? 'Salir de pantalla completa' : 'Pantalla completa',
            hint: 'F',
            icon: full ? ic(Minimize2) : ic(Maximize2),
            run: () => (void toggleFullscreen(), onClose()),
            keywords: WEB ? 'barra navegador ventana maximizar ocultar fullscreen' : 'barra claude ventana maximizar ocultar fullscreen',
          },
        ]
      : []),
  ]
  // Someone who pays you every month: what they owe, and from there their payment.
  const clients: Item[] = (nq.length >= 2 ? data.clients.filter((c) => norm(`${c.name} ${c.concept}`).includes(nq)) : []).slice(0, 4).map((c) => {
    const owed = owedFees(data.receivables, c.id, today)
    return {
      id: `c-${c.id}`,
      group: 'Clientes',
      label: c.concept ? `${c.name} · ${c.concept}` : c.name,
      hint: owed.length ? `Te debe ${feeWords(owed)}: ${money(owed.reduce((n, r) => n + leftOf(r), 0))}` : c.active ? 'Al día' : 'Cobros en pausa',
      icon: ic(CalendarCheck),
      run: () => openSheet({ kind: 'clientView', clientId: c.id }),
    }
  })
  const nav: Item[] = NAV.map((n) => ({ id: `n-${n.id}`, group: 'Ir a', label: n.label, hint: `G ${n.key.toUpperCase()}`, icon: <n.icon size={18} aria-hidden="true" />, run: () => (go(n.id), onClose()), keywords: n.hint }))
  const match = (i: Item) => !nq || norm(`${i.label} ${i.keywords ?? ''}`).includes(nq)
  items.push(...clients, ...actions.filter(match).slice(0, nq ? 6 : 4), ...nav.filter(match).slice(0, nq ? 6 : 10))

  // 3. Transactions.
  if (nq.length >= 2 && !parsed.length) {
    const hits: Tx[] = []
    for (const t of data.txs) {
      if (norm(`${t.payee} ${t.note ?? ''} ${(t.tags ?? []).join(' ')}`).includes(nq)) hits.push(t)
      if (hits.length >= 6) break
    }
    for (const t of hits)
      items.push({
        id: `t-${t.id}`,
        group: 'Movimientos',
        label: `${t.payee} · ${money(t.type === 'expense' ? -t.amount : t.amount, { currency: ctx.acc.get(t.accountId)?.currency })}`,
        hint: fmtRelDay(t.date, s.locale, today),
        icon: ic(Search),
        run: () => openSheet({ kind: 'tx', tx: t }),
      })
  }

  const cur = Math.min(active, Math.max(0, items.length - 1))
  const pick = (i: Item | undefined) => i?.run()
  const scrollTo = (i: number) => listRef.current?.querySelector(`#${CSS.escape(`${fid}-o${i}`)}`)?.scrollIntoView({ block: 'nearest' })

  const heads = items.map((it, i) => (i === 0 || items[i - 1].group !== it.group ? it.group : ''))
  return (
    <Sheet open onClose={onClose} title="Buscar o agregar" subtitle="Escribe «350 colmado ayer» para guardar al instante.">
      <div className="input mb-3 flex items-center gap-2">
        <Search size={18} className="shrink-0 text-faint" aria-hidden="true" />
        <input
          className="min-w-0 flex-1 bg-transparent text-[17px] outline-none"
          data-autofocus="always"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={`${fid}-list`}
          aria-activedescendant={items.length ? `${fid}-o${cur}` : undefined}
          aria-autocomplete="list"
          aria-label="Buscar o agregar"
          placeholder="Busca o escribe un gasto…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              const n = Math.min(items.length - 1, cur + 1)
              setActive(n)
              scrollTo(n)
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              const n = Math.max(0, cur - 1)
              setActive(n)
              scrollTo(n)
            } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              pick(items[cur])
            }
          }}
        />
      </div>
      <ul ref={listRef} id={`${fid}-list`} role="listbox" aria-label="Resultados" className="flex flex-col">
        {items.map((it, i) => {
          const head = heads[i]
          return (
            <li key={it.id} role="presentation">
              {head ? (
                <div className="eyebrow px-3 pt-3 pb-1.5" role="presentation">
                  {head}
                </div>
              ) : null}
              <div
                id={`${fid}-o${i}`}
                role="option"
                aria-selected={i === cur}
                tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(it)}
                className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[12px] px-3 py-2 ${i === cur ? 'bg-raised' : ''}`}
              >
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${it.id === 'quick-add' ? 'bg-brand text-white' : 'bg-raised text-mute'}`}>{it.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{it.label}</span>
                  {it.hint && it.group !== 'Ir a' && it.group !== 'Acciones' ? <span className="block truncate text-[13px] text-mute">{it.hint}</span> : null}
                </span>
                {it.hint && (it.group === 'Ir a' || it.group === 'Acciones') ? <kbd className="hidden rounded-[6px] bg-raised px-1.5 py-0.5 text-[12px] text-mute sm:inline">{it.hint}</kbd> : null}
              </div>
            </li>
          )
        })}
        {!items.length ? <li className="px-3 py-6 text-center text-sm text-mute">Sin resultados para «{q}».</li> : null}
      </ul>
    </Sheet>
  )
}
