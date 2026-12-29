import type { ISODate } from './dates'

interface Entry {
  id: string
  date: ISODate
  /** When it was last written down. */
  at?: number
}
interface Entries<T> {
  list: T[]
  /** Ids deleted by hand, so that they do not come back from another device. */
  dropped?: string[]
}

/**
 * One list of entries (payments, contributions) changed on two devices before they synced: the entries of both
 * copies stay (the newer copy of one changed on both), and one deleted on either side stays deleted.
 */
export function mergeEntries<T extends Entry>(remote: Entries<T>, local: Entries<T>): { list: T[]; dropped: string[] } {
  const dropped = new Set([...(remote.dropped ?? []), ...(local.dropped ?? [])])
  const byId = new Map<string, T>()
  for (const e of [...remote.list, ...local.list]) {
    const had = byId.get(e.id)
    if (!had || (e.at ?? 0) >= (had.at ?? 0)) byId.set(e.id, e)
  }
  const list = [...byId.values()].filter((e) => !dropped.has(e.id)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return { list, dropped: [...dropped] }
}
