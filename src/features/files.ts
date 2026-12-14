import { use, errCode, type Downloads } from '../app/platform'
import type { Tx } from '../data/types'
import type { Ctx } from '../engine/finance'
import { toCSV } from '../lib/csv'

let dl: Downloads | null | undefined
void use<Downloads>('downloads').then((d) => (dl = d))

export type SaveResult = 'saved' | 'delivered' | 'fallback' | 'declined' | 'error'

/** Save a text file: through the host when it offers downloads, else a plain browser download. */
export async function saveFile(filename: string, data: string): Promise<SaveResult> {
  const d = dl === undefined ? await use<Downloads>('downloads') : dl
  if (d) {
    try {
      const r = await d.save({ filename, data })
      return r.status
    } catch (e) {
      const c = errCode(e)
      return c === 'declined' || c === 'dismissed' || c === 'cancelled' ? 'declined' : 'error'
    }
  }
  try {
    const type = filename.endsWith('.json') ? 'application/json' : 'text/csv;charset=utf-8'
    const url = URL.createObjectURL(new Blob([data], { type }))
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    return 'fallback'
  } catch {
    return 'error'
  }
}

export function savedMessage(r: SaveResult, what: string): { text: string; tone: 'ok' | 'error' | 'info' } | null {
  if (r === 'saved' || r === 'fallback') return { text: `${what} descargado`, tone: 'ok' }
  if (r === 'delivered') return { text: `${what} listo para guardar`, tone: 'ok' }
  if (r === 'declined') return null
  return { text: `No se pudo descargar ${what.toLowerCase()}. Intenta de nuevo.`, tone: 'error' }
}

const TYPE: Record<Tx['type'], string> = { expense: 'Gasto', income: 'Ingreso', transfer: 'Transferencia', adjust: 'Ajuste' }

/** Movements as a spreadsheet-friendly CSV (with a BOM so Excel reads the accents). */
export function txsCsv(txs: Tx[], ctx: Ctx): string {
  const rows: (string | number)[][] = [['Fecha', 'Tipo', 'Concepto', 'Categoría', 'Cuenta', 'Hacia', 'Monto', 'Moneda', 'Nota', 'Etiquetas']]
  for (const t of txs) {
    const acc = ctx.acc.get(t.accountId)
    rows.push([
      t.date,
      TYPE[t.type],
      t.payee,
      t.splits?.length ? t.splits.map((x) => ctx.cat.get(x.categoryId)?.name ?? '').join(' + ') : (ctx.cat.get(t.categoryId ?? '')?.name ?? ''),
      acc?.name ?? '',
      t.toAccountId ? (ctx.acc.get(t.toAccountId)?.name ?? '') : '',
      ((t.type === 'expense' ? -t.amount : t.amount) / 100).toFixed(2),
      acc?.currency ?? ctx.s.baseCurrency,
      t.note ?? '',
      (t.tags ?? []).join(' '),
    ])
  }
  return `\uFEFF${toCSV(rows)}`
}
