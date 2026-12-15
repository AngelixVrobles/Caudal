import { useSyncExternalStore } from 'react'
import { use, errCode, type Downloads } from '../app/platform'
import { WEB } from '../app/target'
import { store } from '../data/store'
import type { Tx } from '../data/types'
import type { Ctx } from '../engine/finance'
import { toCSV } from '../lib/csv'
import { todayISO } from '../lib/dates'
import { toast } from '../ui/toast'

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
  const type = filename.endsWith('.json') ? 'application/json' : 'text/csv;charset=utf-8'
  // On a phone, the share sheet is the reliable way to keep a file: «Guardar en Archivos», Drive, WhatsApp…
  if (WEB && onPhone()) {
    try {
      const file = new File([data], filename, { type })
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: filename })
        return 'delivered'
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'declined'
      // Anything else: fall back to a plain download below.
    }
  }
  try {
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

function onPhone(): boolean {
  const ua = navigator.userAgent
  return /Android|iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

// --- backups --------------------------------------------------------------------------------------

const BACKUP_KEY = 'caudal:last-backup'
const backupSubs = new Set<() => void>()

function lastBackup(): number | null {
  try {
    const v = Number(localStorage.getItem(BACKUP_KEY))
    return v > 0 ? v : null
  } catch {
    return null
  }
}

/** Remember when the person last kept a copy of their data, to remind them when it gets old. */
export function markBackup() {
  try {
    localStorage.setItem(BACKUP_KEY, String(Date.now()))
  } catch {
    /* ignore */
  }
  for (const f of backupSubs) f()
}

/** When this device last kept a backup (ms since epoch), or null if never. */
export function useLastBackup(): number | null {
  return useSyncExternalStore(
    (f) => {
      backupSubs.add(f)
      return () => backupSubs.delete(f)
    },
    lastBackup,
    () => null,
  )
}

/** Download (or, on a phone, share) a full backup. Call it from a click: phones refuse to share otherwise. */
export async function downloadBackup() {
  const r = await saveFile(`caudal-respaldo-${todayISO()}.json`, JSON.stringify(store.exportAll(), null, 1))
  if (r === 'saved' || r === 'fallback' || r === 'delivered') markBackup()
  const m = savedMessage(r, 'Respaldo')
  if (m) toast(m.text, { tone: m.tone })
}

const PICK_BACKUP = 'Elige el .json que descargaste en Ajustes.'

/** Read a backup file the person picked: the parsed backup and how many items it holds, or the words to show them. */
export async function readBackup(f: File): Promise<{ raw: unknown; items: number } | { error: string }> {
  if (f.size > 20 * 1024 * 1024) return { error: `Ese archivo es demasiado grande para ser un respaldo. ${PICK_BACKUP}` }
  let raw: unknown
  try {
    raw = JSON.parse(await f.text())
  } catch {
    return { error: `No pudimos leer ese archivo. ${PICK_BACKUP}` }
  }
  const docs = (raw as { app?: unknown; docs?: Record<string, { items?: Record<string, unknown> }> } | null)?.docs
  if ((raw as { app?: unknown } | null)?.app !== 'caudal' || !docs || typeof docs !== 'object') return { error: `Ese archivo no es un respaldo de Caudal. ${PICK_BACKUP}` }
  const items = Object.values(docs).reduce((sum, d) => sum + (d && typeof d.items === 'object' && d.items ? Object.keys(d.items).length : 0), 0)
  return { raw, items }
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
