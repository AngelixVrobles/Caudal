import { closeSheet, go, useRoute, useUI } from '../app/state'
import { NAV } from '../app/nav'
import { Sheet } from '../ui/Sheet'
import { TxSheet } from './TxSheet'
import { CaptureSheet } from './Capture'
import { AccountSheet, AdjustSheet, BudgetSheet, BusinessSheet, CategorySheet, ContributeSheet, GoalSheet, RecurringSheet } from './forms'
import { OwedNoteSheet, OwedPaySheet, OwedSheet } from './OwedSheets'
import { SimulateSheet } from './Simulator'
import { CsvImportSheet } from './CsvImport'
import { Palette } from './Palette'
import { canFullscreen } from './fullscreen'
import { WEB } from '../app/target'

const SHORTCUTS: [string, string][] = [
  ['N', 'Agregar movimiento'],
  ['/  o  Ctrl K', 'Buscar o agregar al instante'],
  ['P', 'Ocultar o mostrar montos'],
  ['F', WEB ? 'Pantalla completa, sin la barra del navegador' : 'Pantalla completa, sin la barra de Claude'],
  ['G luego I', 'Ir a Inicio'],
  ['G luego M', 'Ir a Movimientos'],
  ['G luego P', 'Ir a Presupuesto'],
  ['G luego E', 'Ir a Metas'],
  ['G luego R', 'Ir a Recurrentes'],
  ['G luego N', 'Ir a Negocios'],
  ['G luego C', 'Ir a Cuentas'],
  ['G luego O', 'Ir a Reportes'],
  ['G luego D', 'Ir a Deudas'],
  ['G luego B', 'Ir a Me deben'],
  ['G luego A', 'Ir al Asistente'],
  ['G luego S', 'Ir a Ajustes'],
  ['?', 'Ver estos atajos'],
  ['Esc', 'Cerrar la ventana abierta'],
]

function MoreSheet({ onClose }: { onClose: () => void }) {
  const route = useRoute()
  const extra = NAV.filter((n) => !['inicio', 'movimientos', 'presupuesto'].includes(n.id))
  return (
    <Sheet open onClose={onClose} title="Más">
      <nav aria-label="Más secciones">
        <ul className="grid grid-cols-2 gap-2">
          {extra.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                aria-current={route === n.id ? 'page' : undefined}
                onClick={() => {
                  go(n.id)
                  onClose()
                }}
                className={`flex w-full flex-col items-start gap-3 rounded-[20px] p-4 text-left transition-colors ${route === n.id ? 'bg-raised ring-2 ring-[var(--c-ink)]' : 'bg-raised/60 hover:bg-raised'}`}
              >
                <n.icon size={22} aria-hidden="true" />
                <span>
                  <span className="block font-semibold">{n.label}</span>
                  <span className="block text-[13px] leading-snug text-mute">{n.hint}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </Sheet>
  )
}

function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} title="Atajos de teclado">
      <dl className="divide-y divide-divider">
        {SHORTCUTS.filter(([k]) => k !== 'F' || canFullscreen()).map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[15px]">{v}</dt>
            <dd>
              <kbd className="rounded-[8px] bg-raised px-2 py-1 font-mono text-[13px]">{k}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Sheet>
  )
}

/** The one place sheets are mounted. Each sheet gets a fresh key so its form state starts clean. */
export function Sheets() {
  const { sheet } = useUI()
  if (!sheet) return null
  const close = closeSheet
  switch (sheet.kind) {
    case 'tx':
      return <TxSheet key={`tx-${sheet.tx?.id ?? 'new'}`} tx={sheet.tx} draft={sheet.draft} onClose={close} />
    case 'capture':
      return <CaptureSheet key={`cap-${sheet.mode ?? 'text'}-${sheet.text ?? ''}`} mode={sheet.mode} text={sheet.text} onClose={close} />
    case 'account':
      return <AccountSheet key={`acc-${sheet.account?.id ?? 'new'}`} account={sheet.account} onClose={close} />
    case 'adjust':
      return <AdjustSheet key={`adj-${sheet.account.id}`} account={sheet.account} onClose={close} />
    case 'goal':
      return <GoalSheet key={`goal-${sheet.goal?.id ?? 'new'}`} goal={sheet.goal} onClose={close} />
    case 'contribute':
      return <ContributeSheet key={`con-${sheet.goal.id}`} goal={sheet.goal} onClose={close} />
    case 'recurring':
      return <RecurringSheet key={`rec-${sheet.rec?.id ?? 'new'}`} rec={sheet.rec} draft={sheet.draft} onClose={close} />
    case 'budget':
      return <BudgetSheet key={`bud-${sheet.categoryId}`} categoryId={sheet.categoryId} onClose={close} />
    case 'category':
      return <CategorySheet key={`cat-${sheet.category?.id ?? 'new'}`} category={sheet.category} draft={sheet.draft} onClose={close} />
    case 'business':
      return <BusinessSheet key={`biz-${sheet.business?.id ?? 'new'}`} business={sheet.business} onClose={close} />
    case 'owed':
      return <OwedSheet key={`owed-${sheet.owed?.id ?? 'new'}`} owed={sheet.owed} draft={sheet.draft} onClose={close} />
    case 'owedPay':
      return <OwedPaySheet key={`pay-${sheet.owed.id}`} owed={sheet.owed} onClose={close} />
    case 'owedNote':
      return <OwedNoteSheet key={`note-${sheet.person}`} person={sheet.person} onClose={close} />
    case 'simulate':
      return <SimulateSheet onClose={close} />
    case 'csv':
      return <CsvImportSheet onClose={close} />
    case 'palette':
      return <Palette onClose={close} />
    case 'more':
      return <MoreSheet onClose={close} />
    case 'shortcuts':
      return <ShortcutsSheet onClose={close} />
  }
}
