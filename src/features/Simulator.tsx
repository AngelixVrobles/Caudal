import { useId, useState } from 'react'
import { CircleCheck, CircleX, TriangleAlert } from 'lucide-react'
import { useDerived } from '../app/state'
import { Sheet } from '../ui/Sheet'
import { AmountInput, Field, Segmented } from '../ui/Field'
import { useMoney } from '../ui/Money'
import { fmtMonth } from '../lib/dates'
import { fmtNumber } from '../lib/money'
import { simulate, type PayMode } from '../engine/plan'

const MONTHS = [3, 6, 9, 12, 18, 24]

export function SimulateSheet({ onClose }: { onClose: () => void }) {
  const { ctx, sts, fc, worth } = useDerived()
  const money = useMoney()
  const fid = useId()
  const card = ctx.data.accounts.find((a) => a.type === 'credit' && !a.archived && a.apr)
  const [price, setPrice] = useState<number | null>(null)
  const [mode, setMode] = useState<PayMode>('cash')
  const [months, setMonths] = useState(6)
  const [apr, setApr] = useState(String(card?.apr ?? 60))
  const aprN = Math.max(0, Math.min(300, Number(apr.replace(',', '.')) || 0))
  const r = price && price > 0 ? simulate(ctx, sts, fc, worth, { price, mode, months, apr: aprN }) : null
  const tone = r?.verdict === 'yes' ? 'pos' : r?.verdict === 'tight' ? 'warn' : 'neg'
  const Verdict = r?.verdict === 'yes' ? CircleCheck : r?.verdict === 'tight' ? TriangleAlert : CircleX
  const loc = ctx.s.locale

  return (
    <Sheet open onClose={onClose} title="¿Me alcanza?" subtitle="Mira el efecto de una compra antes de hacerla." wide>
      <div className="flex flex-col gap-4">
        <Field label="Precio" htmlFor={`${fid}-p`}>
          <AmountInput id={`${fid}-p`} value={price} onChange={setPrice} large autoFocus />
        </Field>
        <Segmented<PayMode>
          label="Forma de pago"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'cash', label: 'De contado' },
            { value: 'installments', label: 'Cuotas sin intereses' },
            { value: 'credit', label: 'A crédito' },
          ]}
        />
        {mode !== 'cash' ? (
          <fieldset>
            <legend className="label">Plazo</legend>
            <div className="flex flex-wrap gap-2">
              {MONTHS.map((m) => (
                <button key={m} type="button" className="chip" aria-pressed={months === m} onClick={() => setMonths(m)}>
                  {m} meses
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}
        {mode === 'credit' ? (
          <Field label="Tasa anual (%)" htmlFor={`${fid}-apr`} hint={card ? `Tomada de ${card.name}.` : 'Las tarjetas suelen cobrar entre 30% y 70% al año.'}>
            <input id={`${fid}-apr`} className="input num" inputMode="decimal" value={apr} onChange={(e) => setApr(e.target.value.replace(/[^\d.,]/g, ''))} />
          </Field>
        ) : null}

        {r ? (
          <section className="anim-rise rounded-[20px] bg-raised p-4 sm:p-5" aria-live="polite" aria-label="Resultado">
            <div className="flex items-center gap-3">
              <span className={`grid h-11 w-11 place-items-center rounded-full ${tone === 'pos' ? 'text-pos' : tone === 'warn' ? 'text-warn' : 'text-neg'}`} style={{ background: `color-mix(in oklab, var(--c-${tone}) 16%, transparent)` }}>
                <Verdict size={24} aria-hidden="true" />
              </span>
              <div>
                <div className="display text-[24px]">{r.verdict === 'yes' ? 'Sí te alcanza' : r.verdict === 'tight' ? 'Te alcanza, pero justo' : 'Mejor no por ahora'}</div>
                <div className="text-sm text-mute">{mode === 'cash' ? 'Pagando de contado' : `${months} pagos de ${money(r.monthly)}`}</div>
              </div>
            </div>
            <ul className="mt-3 flex flex-col gap-1.5 text-[15px]">
              {r.reasons.map((x) => (
                <li key={x} className="flex gap-2">
                  <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-mute" aria-hidden="true" />
                  {x}
                </li>
              ))}
            </ul>
            <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Item label={mode === 'cash' ? 'Pagas hoy' : 'Mensualidad'} value={money(r.monthly)} />
              <Item label="Costo total" value={money(r.totalCost)} sub={r.interestCost > 0 ? `+${money(r.interestCost)} de intereses` : 'Sin intereses'} subTone={r.interestCost > 0 ? 'neg' : undefined} />
              <Item label="Te quedaría este periodo" value={money(r.leftAfter)} tone={r.leftAfter < 0 ? 'neg' : undefined} />
              <Item label="Saldo más bajo (30 días)" value={money(r.minAfter)} tone={r.minAfter < 0 ? 'neg' : undefined} />
              {r.emergencyMonthsAfter !== null ? <Item label="Fondo de emergencia" value={`${fmtNumber(Math.max(0, r.emergencyMonthsAfter), loc, 1)} meses`} /> : null}
              {mode !== 'cash' ? <Item label="Terminas de pagar" value={fmtMonth(r.endDate, loc, true)} /> : null}
            </dl>
            {r.goalDelay ? (
              <p className="mt-3 text-sm text-mute">
                Equivale a {fmtNumber(r.goalDelay.months, loc, 1)} {r.goalDelay.months === 1 ? 'mes' : 'meses'} de aportes a «{r.goalDelay.name}».
              </p>
            ) : null}
            {r.saveMonths && r.verdict !== 'yes' ? (
              <p className="mt-2 text-sm text-mute">
                Con lo que te sobra cada mes, lo juntarías en {r.saveMonths} {r.saveMonths === 1 ? 'mes' : 'meses'} sin pedir prestado.
              </p>
            ) : null}
          </section>
        ) : (
          <p className="text-sm text-mute">Usamos tu saldo, tus pagos programados y tu ritmo de gasto de los últimos meses.</p>
        )}
      </div>
    </Sheet>
  )
}

function Item({ label, value, sub, tone, subTone }: { label: string; value: string; sub?: string; tone?: 'neg'; subTone?: 'neg' }) {
  return (
    <div className="rounded-[12px] bg-surface p-3">
      <dt className="text-[12px] font-medium text-mute">{label}</dt>
      <dd className={`num money-sensitive mt-0.5 text-[17px] font-semibold ${tone === 'neg' ? 'text-neg' : ''}`}>{value}</dd>
      {sub ? <dd className={`text-[12px] ${subTone === 'neg' ? 'text-neg' : 'text-mute'}`}>{sub}</dd> : null}
    </div>
  )
}
