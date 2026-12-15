import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  KeyRound,
  ArrowUp, CalendarClock, ChartPie, Check, CircleCheck, CircleX, Mic, PiggyBank, Plane, RotateCcw, Search, Settings2, Sparkles, Square,
  TriangleAlert, Wallet, Wrench, X, Pencil,
} from 'lucide-react'
import { useData } from '../data/store'
import { store } from '../data/store'
import { go, goTo, openSheet, useDerived } from '../app/state'
import { useAI } from '../features/ai'
import { useDictation } from '../features/voice'
import { clearChat, restoreChat, retry, send, stopChat, updateCard, useChat, type BudgetCard, type Card, type Msg, type SimCard, type TxCard } from '../features/assistant'
import { Money, useMoney } from '../ui/Money'
import { Empty, PageHead, Tile } from '../ui/bits'
import { Logo } from '../ui/Logo'
import { toast } from '../ui/toast'
import { fmtRelDay } from '../lib/dates'
import type { Budget } from '../data/types'

// --- plain-text rendering: paragraphs, "- " lists and **bold**, never markup ----------------------

const MONEY_RE = /([-−+]?\s?(?:[A-Z]{1,3})?[$€£]\s?\d[\d.,]*\d|[-−+]?\d[\d.,]*\s?(?:DOP|USD|EUR|MXN|COP|ARS|CLP|PEN|GBP|BRL)\b)/g

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  text.split(/(\*\*[^*\n]+\*\*)/g).forEach((part, i) => {
    if (!part) return
    const bold = part.startsWith('**') && part.endsWith('**') && part.length > 4
    const body = bold ? part.slice(2, -2) : part
    const bits = body.split(MONEY_RE).map((b, j) =>
      j % 2 === 1 ? (
        <span key={`${key}-${i}-${j}`} className="num money-sensitive whitespace-nowrap">
          {b}
        </span>
      ) : (
        b
      ),
    )
    out.push(bold ? <strong key={`${key}-${i}`} className="font-semibold text-ink">{bits}</strong> : <Fragment key={`${key}-${i}`}>{bits}</Fragment>)
  })
  return out
}

const BULLET = /^([-•*]|\d+[.)])\s+/

/** One block can mix a lead-in line and a list ("Lo que más pesa:\n- Alquiler…"): split it into runs. */
function runs(lines: string[]): { list: boolean; lines: string[] }[] {
  const out: { list: boolean; lines: string[] }[] = []
  for (const l of lines) {
    const list = BULLET.test(l)
    const last = out[out.length - 1]
    if (last && last.list === list) last.lines.push(l)
    else out.push({ list, lines: [l] })
  }
  return out
}

function RichText({ text }: { text: string }) {
  const blocks = text
    .replace(/\r/g, '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
  return (
    <div className="space-y-2.5">
      {blocks.map((b, bi) => (
        <div key={bi} className="space-y-1">
          {runs(b.split('\n').map((l) => l.trim()).filter(Boolean)).map((r, ri) => {
            const k = `${bi}-${ri}`
            if (r.list) {
              const items = r.lines.map((l, li) => <li key={li}>{inline(l.replace(BULLET, ''), `${k}-${li}`)}</li>)
              return /^\d/.test(r.lines[0]) ? (
                <ol key={k} className="list-decimal space-y-1 pl-5 marker:text-mute">
                  {items}
                </ol>
              ) : (
                <ul key={k} className="list-disc space-y-1 pl-5 marker:text-mute">
                  {items}
                </ul>
              )
            }
            return (
              <p key={k}>
                {r.lines.map((l, li) => (
                  <Fragment key={li}>
                    {li ? <br /> : null}
                    {inline(l.replace(/^#{1,6}\s+/, ''), `${k}-${li}`)}
                  </Fragment>
                ))}
              </p>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// --- proposal cards -----------------------------------------------------------------------------------

function TxProposal({ msgId, c }: { msgId: string; c: TxCard }) {
  const data = useData()
  const { ctx, today } = useDerived()
  const saved = data.txs.find((t) => t.id === c.tx.id)
  const t = saved ?? c.tx
  const cat = t.categoryId ? ctx.cat.get(t.categoryId) : undefined
  const acc = ctx.acc.get(t.accountId)
  const to = t.toAccountId ? ctx.acc.get(t.toAccountId) : undefined
  const kind = t.type === 'income' ? 'Ingreso' : t.type === 'transfer' ? 'Transferencia' : 'Gasto'
  const dismissed = !saved && c.status === 'dismissed'
  const save = () => {
    store.saveTx(c.tx)
    toast('Movimiento guardado', { action: { label: 'Deshacer', run: () => store.removeTx(c.tx) } })
  }
  return (
    <div className={`card-tight ${dismissed ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-3">
        <Tile icon={t.type === 'transfer' ? 'Repeat' : (cat?.icon ?? 'CircleDashed')} color={t.type === 'transfer' ? 'gray' : cat?.color} size={40} />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 wrap-break-word font-semibold">{t.payee}</div>
          <div className="truncate text-[13px] text-mute">
            {kind} · {t.type === 'transfer' ? `${acc?.name ?? '—'} → ${to?.name ?? '—'}` : `${cat?.name ?? 'Sin categoría'} · ${acc?.name ?? '—'}`} · {fmtRelDay(t.date, ctx.s.locale, today)}
          </div>
        </div>
        <Money cents={t.type === 'expense' ? -t.amount : t.amount} tone={t.type === 'income' ? 'pos' : 'none'} className="shrink-0 text-[17px] font-semibold" sign={t.type === 'income'} />
      </div>
      {saved ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="badge badge-pos">
            <CircleCheck size={12} aria-hidden="true" /> Guardado
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openSheet({ kind: 'tx', tx: saved })}>
            <Pencil size={15} aria-hidden="true" /> Editar
          </button>
        </div>
      ) : dismissed ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="badge">Descartado</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateCard(msgId, c.id, { status: 'pending' })}>
            <RotateCcw size={15} aria-hidden="true" /> Recuperar
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={save}>
            <Check size={16} aria-hidden="true" /> Guardar
          </button>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => openSheet({ kind: 'tx', draft: c.tx })}>
            <Pencil size={15} aria-hidden="true" /> Editar antes
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateCard(msgId, c.id, { status: 'dismissed' })}>
            <X size={16} aria-hidden="true" /> Descartar
          </button>
        </div>
      )}
    </div>
  )
}

function BudgetProposal({ msgId, c }: { msgId: string; c: BudgetCard }) {
  const data = useData()
  const { ctx } = useDerived()
  const total = c.items.reduce((s, i) => s + i.amount, 0)
  const apply = () => {
    const prevs = c.items.map((i) => ({ id: i.categoryId, prev: data.budgets[i.categoryId] as Budget | undefined }))
    store.bulk({ lists: c.items.map((i) => ({ kind: 'budgets' as const, item: { ...(data.budgets[i.categoryId] ?? { categoryId: i.categoryId }), amount: i.amount } satisfies Budget })) })
    updateCard(msgId, c.id, { status: 'saved' })
    toast(c.items.length === 1 ? 'Límite aplicado' : `${c.items.length} límites aplicados`, {
      action: {
        label: 'Deshacer',
        run: () => {
          store.bulk({ lists: prevs.filter((p) => p.prev).map((p) => ({ kind: 'budgets' as const, item: p.prev })), removes: prevs.filter((p) => !p.prev).map((p) => ({ kind: 'budgets' as const, id: p.id })) })
          updateCard(msgId, c.id, { status: 'pending' })
        },
      },
    })
  }
  return (
    <div className={`card-tight ${c.status === 'dismissed' ? 'opacity-60' : ''}`}>
      <div className="flex items-baseline justify-between gap-3">
        <div className="eyebrow">Propuesta de presupuesto mensual</div>
        <Money cents={total} className="font-semibold" decimals="never" />
      </div>
      <ul className="mt-2 divide-y divide-line">
        {c.items.map((i) => {
          const cat = ctx.cat.get(i.categoryId)
          const now = data.budgets[i.categoryId]?.amount
          return (
            <li key={i.categoryId} className="flex items-center gap-3 py-2">
              <Tile icon={cat?.icon ?? 'CircleDashed'} color={cat?.color} size={30} />
              <span className="min-w-0 flex-1 truncate text-[15px]">{cat?.name ?? i.categoryId}</span>
              {now !== undefined && now !== i.amount ? (
                <span className="text-[13px] text-mute">
                  antes <Money cents={now} decimals="never" />
                </span>
              ) : null}
              <Money cents={i.amount} className="font-semibold" decimals="never" />
            </li>
          )
        })}
      </ul>
      {c.status === 'saved' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="badge badge-pos">
            <CircleCheck size={12} aria-hidden="true" /> Aplicado
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => go('presupuesto')}>
            Ver presupuesto
          </button>
        </div>
      ) : c.status === 'dismissed' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="badge">Descartado</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateCard(msgId, c.id, { status: 'pending' })}>
            <RotateCcw size={15} aria-hidden="true" /> Recuperar
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={apply}>
            <Check size={16} aria-hidden="true" /> Aplicar límites
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateCard(msgId, c.id, { status: 'dismissed' })}>
            <X size={16} aria-hidden="true" /> Descartar
          </button>
        </div>
      )}
    </div>
  )
}

function SimProposal({ c }: { c: SimCard }) {
  const money = useMoney()
  const r = c.result
  const V = r.verdict === 'yes' ? CircleCheck : r.verdict === 'tight' ? TriangleAlert : CircleX
  const tone = r.verdict === 'yes' ? 'text-pos' : r.verdict === 'tight' ? 'text-warn' : 'text-neg'
  const label = r.verdict === 'yes' ? 'Sí te alcanza' : r.verdict === 'tight' ? 'Te alcanza, pero justo' : 'Mejor no por ahora'
  const how = c.mode === 'cash' ? 'De contado' : c.mode === 'installments' ? `${c.months} cuotas sin intereses` : `A crédito, ${c.months} meses`
  return (
    <div className="card-tight">
      <div className="flex items-center gap-3">
        <V size={26} className={tone} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{label}</div>
          <div className="text-[13px] text-mute">
            <Money cents={c.price} decimals="never" /> · {how}
          </div>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[14px]">
        {c.mode !== 'cash' ? (
          <div>
            <dt className="text-mute">Mensualidad</dt>
            <dd className="num money-sensitive font-semibold">{money(r.monthly, { decimals: 'never' })}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-mute">Te quedaría este periodo</dt>
          <dd className={`num money-sensitive font-semibold ${r.leftAfter < 0 ? 'text-neg' : ''}`}>{money(r.leftAfter, { decimals: 'never' })}</dd>
        </div>
        <div>
          <dt className="text-mute">Saldo más bajo (30 días)</dt>
          <dd className={`num money-sensitive font-semibold ${r.minAfter < 0 ? 'text-neg' : ''}`}>{money(r.minAfter, { decimals: 'never' })}</dd>
        </div>
        {r.interestCost > 0 ? (
          <div>
            <dt className="text-mute">Intereses</dt>
            <dd className="num money-sensitive font-semibold text-neg">{money(r.interestCost, { decimals: 'never' })}</dd>
          </div>
        ) : null}
      </dl>
    </div>
  )
}

function CardView({ msgId, c }: { msgId: string; c: Card }) {
  if (c.kind === 'tx') return <TxProposal msgId={msgId} c={c} />
  if (c.kind === 'budget') return <BudgetProposal msgId={msgId} c={c} />
  return <SimProposal c={c} />
}

// --- messages -------------------------------------------------------------------------------------------

function Bubble({ m, last }: { m: Msg; last: boolean }) {
  if (m.role === 'user')
    return (
      <li className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-md bg-raised px-4 py-2.5 text-[15px] leading-relaxed text-ink">{m.text}</div>
      </li>
    )
  const thinking = m.pending && !m.text
  return (
    <li className="flex gap-3">
      <Logo size={30} className="mt-0.5 shrink-0 self-start" />
      <div className="min-w-0 flex-1 space-y-3">
        {m.tools?.length ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Lo que consultó">
            {[...new Set(m.tools)].map((t) => (
              <li key={t} className="inline-flex items-center gap-1 rounded-full bg-raised px-2.5 py-1 text-[12px] text-mute">
                <Wrench size={12} aria-hidden="true" /> {t}
              </li>
            ))}
          </ul>
        ) : null}
        {thinking ? (
          <div className="flex h-7 items-center gap-1.5" aria-hidden="true">
            <span className="h-2 w-2 animate-pulse rounded-full bg-mute" />
            <span className="h-2 w-2 animate-pulse rounded-full bg-mute [animation-delay:150ms]" />
            <span className="h-2 w-2 animate-pulse rounded-full bg-mute [animation-delay:300ms]" />
          </div>
        ) : null}
        {m.text ? (
          <div className="text-[15px] leading-relaxed text-ink/90">
            <RichText text={m.text} />
          </div>
        ) : null}
        {m.cards.map((c) => (
          <CardView key={c.id} msgId={m.id} c={c} />
        ))}
        {m.stopped ? <p className="text-[13px] text-mute">Respuesta detenida.</p> : null}
        {m.error ? (
          <div className="flex flex-wrap items-center gap-2 text-[14px]">
            <TriangleAlert size={16} className="shrink-0 text-warn" aria-hidden="true" />
            <span>{m.error}</span>
            {last ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => retry(m.id)}>
                <RotateCcw size={15} aria-hidden="true" /> Reintentar
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  )
}

// --- composer -------------------------------------------------------------------------------------------

function Composer({ busy, onSend }: { busy: boolean; onSend: (t: string) => void }) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const voice = useDictation((t) => {
    setText((v) => (v.trim() ? `${v.trim()} ${t}` : t))
    ref.current?.focus()
  })
  const submit = () => {
    const q = text.trim()
    if (!q || busy) return
    onSend(q)
    setText('')
  }
  const rows = Math.min(6, Math.max(1, text.split('\n').length, Math.ceil(text.length / 60)))
  return (
    <div className="sticky z-10 -mx-4 mt-4 bg-linear-to-t from-canvas from-75% to-transparent px-4 pb-3 pt-6 lg:mx-0 lg:px-0" style={{ bottom: 'var(--tabbar, 0px)' }}>
    <form
      className="rounded-[26px] border border-line bg-surface p-2 transition-colors has-[textarea:focus-visible]:border-[color:var(--c-focus)]"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <label htmlFor="ask" className="sr-only">
        Escribe tu pregunta
      </label>
      <div className="flex items-end gap-1.5">
        <textarea
          id="ask"
          ref={ref}
          rows={rows}
          value={voice.listening && voice.partial ? `${text}${text ? ' ' : ''}${voice.partial}` : text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={voice.listening ? 'Te escucho…' : 'Pregunta o pide algo…'}
          maxLength={2000}
          enterKeyHint="send"
          className="min-h-[44px] flex-1 resize-none bg-transparent px-3 py-2.5 text-[16px] leading-6 text-ink outline-none placeholder:text-mute"
        />
        {voice.available ? (
          <button
            type="button"
            className={`icon-btn shrink-0 ${voice.listening ? 'listening bg-neg/15 text-neg' : ''}`}
            onClick={voice.listening ? voice.stop : voice.start}
            aria-pressed={voice.listening}
            aria-label={voice.listening ? 'Terminar dictado' : 'Dictar pregunta'}
          >
            <Mic size={20} aria-hidden="true" />
          </button>
        ) : null}
        {busy ? (
          <button type="button" className="icon-btn shrink-0 bg-ink text-canvas hover:bg-ink" onClick={stopChat} aria-label="Detener respuesta">
            <Square size={16} fill="currentColor" aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" className="icon-btn shrink-0 bg-brand text-white hover:bg-brand disabled:opacity-40" disabled={!text.trim()} aria-label="Enviar">
            <ArrowUp size={20} aria-hidden="true" />
          </button>
        )}
      </div>
      {voice.error ? <p className="px-3 pb-1 text-[13px] text-warn">{voice.error}</p> : null}
    </form>
    </div>
  )
}

// --- screen -----------------------------------------------------------------------------------------------

export function Asistente() {
  const ai = useAI()
  const msgs = useChat()
  const money = useMoney()
  const endRef = useRef<HTMLDivElement>(null)
  const busy = msgs.some((m) => m.pending)
  const last = msgs[msgs.length - 1]
  const count = msgs.length
  const lastLen = last?.text.length ?? 0
  const lastCards = last?.cards.length ?? 0

  useEffect(() => {
    if (!count) return
    const nearEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 220
    if (nearEnd || lastLen === 0) endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [count, lastLen, lastCards])

  const reset = () => {
    const old = clearChat()
    toast('Conversación borrada', { action: { label: 'Deshacer', run: () => restoreChat(old) } })
  }

  const suggestions = [
    { icon: ChartPie, text: '¿En qué gasté más este mes?' },
    { icon: Plane, text: `¿Me alcanza para un viaje de ${money(800000, { decimals: 'never' })}?` },
    { icon: Wallet, text: `Anota un café de ${money(6500, { decimals: 'never' })} con mi cuenta principal` },
    { icon: PiggyBank, text: 'Arma un presupuesto con lo que de verdad gasto' },
    { icon: CalendarClock, text: '¿Qué pagos vienen en las próximas dos semanas?' },
    { icon: Search, text: '¿Cuánto llevo gastado en suscripciones?' },
  ]

  const head = (
    <PageHead
      title="Asistente"
      sub="Pregúntale a Claude por tu dinero. Consulta tus datos y te propone cambios que tú confirmas."
      actions={
        count ? (
          <button type="button" className="btn btn-soft btn-sm" onClick={reset}>
            <RotateCcw size={16} aria-hidden="true" /> Nueva conversación
          </button>
        ) : null
      }
    />
  )

  if (ai.state === 'off')
    return (
      <div className="max-w-[760px]">
        {head}
        <div className="card">
          {ai.byUser ? (
            <Empty icon="Sparkles" title="Apagaste la IA" body="Mientras esté apagada, Caudal no le envía nada a Claude. Puedes encenderla en Ajustes cuando quieras.">
              <button type="button" className="btn btn-primary" onClick={() => go('ajustes')}>
                <Settings2 size={18} aria-hidden="true" /> Ir a Ajustes
              </button>
            </Empty>
          ) : ai.needsKey ? (
            <Empty
              icon="Sparkles"
              title="Conecta Claude para usar el Asistente"
              body="El Asistente usa tu propia clave de Anthropic. La conectas una vez en Ajustes, en cada dispositivo, y pagas solo lo que uses: unos centavos de dólar por pregunta."
            >
              <button type="button" className="btn btn-primary" onClick={() => goTo('ajustes', 's-ia')}>
                <KeyRound size={18} aria-hidden="true" /> Conectar mi clave
              </button>
            </Empty>
          ) : (
            <Empty icon="Sparkles" title="El asistente no está disponible aquí" body="Abre Caudal dentro de Claude para preguntarle por tu dinero. Todo lo demás funciona igual." />
          )}
        </div>
      </div>
    )

  return (
    <div className="flex min-h-[calc(100dvh-var(--topbar,0px)-var(--tabbar,0px)-48px)] max-w-[760px] flex-col">
      {head}
      {count ? (
        <ol className="flex-1 space-y-6" aria-label="Conversación">
          {msgs.map((m, i) => (
            <Bubble key={m.id} m={m} last={i === msgs.length - 1} />
          ))}
        </ol>
      ) : (
        <div className="flex flex-1 flex-col justify-center py-6">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-brand/15 text-brand">
              <Sparkles size={24} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-[22px] leading-tight">¿En qué te ayudo hoy?</h2>
              <p className="text-[14px] text-mute">Toca una idea o escribe la tuya.</p>
            </div>
          </div>
          <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
            {suggestions.map((s) => (
              <li key={s.text}>
                <button
                  type="button"
                  className="flex h-full w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 text-left text-[15px] transition-colors hover:bg-raised disabled:opacity-50"
                  onClick={() => void send(s.text)}
                  disabled={ai.state !== 'ready'}
                >
                  <s.icon size={20} className="shrink-0 text-brand" aria-hidden="true" />
                  <span>{s.text}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-[13px] leading-relaxed text-mute">
            {ai.state === 'ready'
              ? 'Claude lee tus datos solo cuando le preguntas, y nada se guarda sin que lo confirmes. La conversación se borra al cerrar Caudal.'
              : 'Conectando con Claude…'}
          </p>
        </div>
      )}
      <div ref={endRef} />
      <div className="sr-only" aria-live="polite">
        {busy ? 'Claude está respondiendo.' : last?.role === 'assistant' ? (last.error ?? last.text) : ''}
      </div>
      <Composer busy={busy} onSend={(t) => void send(t)} />
      <p className="pb-2 text-center text-[12px] text-mute">Claude puede equivocarse. Revisa las cifras importantes antes de decidir.</p>
    </div>
  )
}
