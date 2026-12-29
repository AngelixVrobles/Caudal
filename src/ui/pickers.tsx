import type { Account, Category, ColorKey } from '../data/types'
import { COLORS, COLOR_KEYS, GROUP_LABEL } from '../data/defaults'
import { Icon, ICON_LABEL, PICKABLE } from './Icon'
import { useData } from '../data/store'

const GROUPS: Category['group'][] = ['needs', 'wants', 'savings', 'income']

export function CategorySelect({
  id,
  value,
  onChange,
  categories,
  kind,
  allowNone,
  noneLabel = 'Sin categoría',
}: {
  id?: string
  value: string | undefined
  onChange: (id: string | undefined) => void
  categories: Category[]
  kind?: 'expense' | 'income'
  allowNone?: boolean
  noneLabel?: string
}) {
  const { businesses } = useData()
  const list = categories.filter((c) => (!c.archived || c.id === value) && (!kind || c.kind === kind))
  // A business's categories sit together under its name.
  const bizIds = new Set(businesses.map((b) => b.id))
  const own = list.filter((c) => !c.businessId || !bizIds.has(c.businessId))
  return (
    <select id={id} className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      {allowNone || !value ? <option value="">{noneLabel}</option> : null}
      {GROUPS.map((g) => {
        const items = own.filter((c) => c.group === g)
        if (!items.length) return null
        return (
          <optgroup key={g} label={GROUP_LABEL[g]}>
            {items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
        )
      })}
      {businesses.map((b) => {
        const items = list.filter((c) => c.businessId === b.id)
        if (!items.length) return null
        return (
          <optgroup key={b.id} label={`Negocio: ${b.name}`}>
            {items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
        )
      })}
    </select>
  )
}

export function AccountSelect({
  id,
  value,
  onChange,
  accounts,
  exclude,
  allowNone,
  noneLabel = 'Ninguna',
  ariaInvalid,
}: {
  id?: string
  value: string | undefined
  onChange: (id: string | undefined) => void
  accounts: Account[]
  exclude?: string
  allowNone?: boolean
  noneLabel?: string
  ariaInvalid?: boolean
}) {
  const list = accounts.filter((a) => (!a.archived || a.id === value) && a.id !== exclude)
  return (
    <select id={id} className="input" value={value ?? ''} aria-invalid={ariaInvalid || undefined} onChange={(e) => onChange(e.target.value || undefined)}>
      {allowNone || !value ? <option value="">{noneLabel}</option> : null}
      {list.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
          {a.currency ? ` · ${a.currency}` : ''}
        </option>
      ))}
    </select>
  )
}

/** One-tap category chips for the categories used most. */
export function QuickCats({ categories, value, onChange, label }: { categories: Category[]; value?: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="scroll-x -mx-5 px-5 sm:-mx-6 sm:px-6">
      <div className="flex gap-2 py-0.5" role="group" aria-label={label}>
        {categories.map((c) => (
          <button key={c.id} type="button" className="chip shrink-0" aria-pressed={value === c.id} onClick={() => onChange(c.id)}>
            <span style={{ color: value === c.id ? undefined : COLORS[c.color] }}>
              <Icon name={c.icon} size={16} />
            </span>
            {c.name}
          </button>
        ))}
      </div>
    </div>
  )
}

export function IconPicker({ value, onChange, color, label = 'Ícono' }: { value: string; onChange: (v: string) => void; color?: ColorKey; label?: string }) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="grid grid-cols-8 gap-1 sm:grid-cols-10" role="radiogroup" aria-label={label}>
        {PICKABLE.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={ICON_LABEL[n] ?? n}
            onClick={() => onChange(n)}
            className={`grid aspect-square min-h-[40px] place-items-center rounded-[10px] transition-colors ${value === n ? 'bg-raised ring-2 ring-[var(--c-ink)]' : 'hover:bg-raised'}`}
            style={value === n && color ? { color: COLORS[color] } : undefined}
          >
            <Icon name={n} size={19} />
          </button>
        ))}
      </div>
    </fieldset>
  )
}

const COLOR_NAMES: Record<ColorKey, string> = {
  blue: 'Azul',
  teal: 'Verde azulado',
  sky: 'Celeste',
  green: 'Verde',
  yellow: 'Amarillo',
  orange: 'Naranja',
  pink: 'Rosa',
  red: 'Rojo',
  brown: 'Café',
  gray: 'Gris',
}

export function ColorPicker({ value, onChange, label = 'Color' }: { value: ColorKey; onChange: (v: ColorKey) => void; label?: string }) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {COLOR_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={value === k}
            aria-label={COLOR_NAMES[k]}
            onClick={() => onChange(k)}
            className="grid h-11 w-11 place-items-center rounded-full"
          >
            <span
              className="block h-8 w-8 rounded-full"
              style={{ background: COLORS[k], boxShadow: value === k ? '0 0 0 3px var(--c-canvas), 0 0 0 5px var(--c-ink)' : undefined }}
            />
          </button>
        ))}
      </div>
    </fieldset>
  )
}
