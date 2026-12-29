import { closeSheet, finishSheet, go, useRoute, useUI, type OpenSheet } from '../app/state'
import { NAV } from '../app/nav'
import { Sheet } from '../ui/Sheet'
import { TxSheet } from './TxSheet'
import { CaptureSheet } from './Capture'
import { AccountSheet, AdjustSheet, BudgetSheet, BusinessSheet, CategorySheet, ConfirmSheet, ContributeSheet, GoalSheet, RecurringSheet } from './forms'
import { CardPaySheet, StatementSheet } from './CardSheets'
import { OwedNoteSheet, OwedPaySheet, OwedSheet } from './OwedSheets'
import { ClientSheet, ClientViewSheet, FeeOrDebtPaySheet, FeeOrDebtSheet, FeePaySheet, FeesImportSheet } from './ClientSheets'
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
  ['G luego T', 'Ir a Tarjetas'],
  ['G luego E', 'Ir a Metas'],
  ['G luego R', 'Ir a Recurrentes'],
  ['G luego N', 'Ir a Negocios'],
  ['G luego L', 'Ir a Mensualidades'],
  ['G luego C', 'Ir a Cuentas'],
  ['G luego O', 'Ir a Reportes'],
  ['G luego D', 'Ir a Deudas'],
  ['G luego B', 'Ir a Me deben'],
  ['G luego A', 'Ir al Asistente'],
  ['G luego S', 'Ir a Ajustes'],
  ['?', 'Ver estos atajos'],
  ['Esc', 'Cerrar la ventana y volver a la anterior'],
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

/** One open window. Closing it goes back to the one it was opened from; finishing it lets that one decide. */
function Window({ w, top }: { w: OpenSheet; top: boolean }) {
  const { sheet } = w
  const close = () => closeSheet(w.id)
  const done = (savedId?: string) => finishSheet(w.id, savedId)
  switch (sheet.kind) {
    case 'tx':
      return <TxSheet tx={sheet.tx} draft={sheet.draft} top={top} onClose={close} onDone={done} />
    case 'capture':
      return <CaptureSheet mode={sheet.mode} text={sheet.text} onClose={close} onDone={done} />
    case 'account':
      return <AccountSheet account={sheet.account} draft={sheet.draft} onClose={close} onDone={done} />
    case 'cardPay':
      return <CardPaySheet account={sheet.account} onClose={close} onDone={done} />
    case 'statement':
      return <StatementSheet account={sheet.account} onClose={close} onDone={done} />
    case 'adjust':
      return <AdjustSheet account={sheet.account} onClose={close} onDone={done} />
    case 'goal':
      return <GoalSheet goal={sheet.goal} onClose={close} onDone={done} />
    case 'contribute':
      return <ContributeSheet goal={sheet.goal} onClose={close} onDone={done} />
    case 'recurring':
      return <RecurringSheet rec={sheet.rec} draft={sheet.draft} onClose={close} onDone={done} />
    case 'confirm':
      return <ConfirmSheet rec={sheet.rec} onClose={close} onDone={done} />
    case 'budget':
      return <BudgetSheet categoryId={sheet.categoryId} onClose={close} onDone={done} />
    case 'category':
      return <CategorySheet category={sheet.category} draft={sheet.draft} onClose={close} onDone={done} />
    case 'business':
      return <BusinessSheet business={sheet.business} onClose={close} onDone={done} />
    case 'owed':
      return sheet.owed?.clientId ? <FeeOrDebtSheet owed={sheet.owed} onClose={close} onDone={done} /> : <OwedSheet owed={sheet.owed} draft={sheet.draft} takeOut={sheet.takeOut} onClose={close} onDone={done} />
    case 'owedPay':
      return sheet.owed.clientId ? <FeeOrDebtPaySheet owed={sheet.owed} onClose={close} onDone={done} /> : <OwedPaySheet owed={sheet.owed} onClose={close} onDone={done} />
    case 'owedNote':
      return <OwedNoteSheet person={sheet.person} clientId={sheet.clientId} onClose={close} />
    case 'client':
      return <ClientSheet client={sheet.client} draft={sheet.draft} onClose={close} onDone={done} />
    case 'clientView':
      return <ClientViewSheet clientId={sheet.clientId} onClose={close} onDone={done} />
    case 'feePay':
      return <FeePaySheet clientId={sheet.clientId} feeId={sheet.feeId} onClose={close} onDone={done} />
    case 'feesImport':
      return <FeesImportSheet onClose={close} onDone={done} />
    case 'simulate':
      return <SimulateSheet onClose={close} />
    case 'csv':
      return <CsvImportSheet onClose={close} onDone={done} />
    case 'palette':
      return <Palette onClose={close} />
    case 'more':
      return <MoreSheet onClose={close} />
    case 'shortcuts':
      return <ShortcutsSheet onClose={close} />
  }
}

/** The one place windows are mounted, oldest first. Each opening is new, so a form always starts clean. */
export function Sheets() {
  const { sheets } = useUI()
  return sheets.map((w, i) => <Window key={w.id} w={w} top={i === sheets.length - 1} />)
}
