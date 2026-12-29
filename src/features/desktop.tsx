import { useEffect, useRef, useState } from 'react'
import { use, type Desktop, type PermissionState } from '../app/platform'
import { useDerived } from '../app/state'
import { useSettings } from '../data/store'
import { fmtMoney } from '../lib/money'
import { toast } from '../ui/toast'

let desk: Desktop | null = null
const deskReady = use<Desktop>('desktop').then((d) => {
  desk = d
  return d
})

/** Caudal's mark on a 256 px square: electric blue tile, three white currents. */
export function drawIcon(): string {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  if (!g) return ''
  g.fillStyle = '#3d5cf5'
  g.beginPath()
  g.roundRect(0, 0, 256, 256, 58)
  g.fill()
  g.strokeStyle = '#ffffff'
  g.lineCap = 'round'
  g.lineWidth = 20
  for (const [y, amp] of [
    [92, 14],
    [130, 16],
    [168, 12],
  ] as const) {
    g.beginPath()
    for (let x = 56; x <= 200; x += 2) {
      const yy = y + Math.sin(((x - 56) / 144) * Math.PI * 2) * amp * 0.6
      if (x === 56) g.moveTo(x, yy)
      else g.lineTo(x, yy)
    }
    g.stroke()
  }
  return c.toDataURL('image/png')
}

export function useDesktop() {
  const [d, setD] = useState<Desktop | null>(desk)
  const [install, setInstall] = useState<'available' | 'installed' | 'unavailable'>('unavailable')
  const [perm, setPerm] = useState<Record<string, PermissionState>>({})
  useEffect(() => {
    let alive = true
    void deskReady.then(async (x) => {
      if (!alive) return
      setD(x)
      if (!x) return
      try {
        const st = await x.install.state()
        if (alive) setInstall(st)
      } catch {
        /* ignore */
      }
      if (x.permissions) {
        try {
          const n = await x.permissions.state('notifications')
          const m = await x.permissions.state('menu-bar')
          if (alive) setPerm({ notifications: n, 'menu-bar': m })
        } catch {
          /* ignore */
        }
      }
    })
    return () => {
      alive = false
    }
  }, [])
  return { d, inApp: !!d?.app, install, setInstall, perm, setPerm }
}

/** Asks the Claude desktop app to install Caudal as its own app, with its own window and no Claude bar. */
export async function installDesktop(d: Desktop, onInstalled: () => void) {
  try {
    const r = await d.install.request()
    if (r === 'installed') {
      onInstalled()
      toast('Caudal quedó instalada en tu computadora')
    } else if (r === 'failed') toast('No se pudo instalar. Intenta de nuevo.', { tone: 'error' })
  } catch {
    toast('No se pudo instalar. Intenta de nuevo.', { tone: 'error' })
  }
}

/** Inside the installed app: icon, Dock badge, menu bar total and bill reminders. */
export function DesktopBridge() {
  const { sts, soon, due } = useDerived()
  const s = useSettings()
  const iconSet = useRef(false)
  useEffect(() => {
    void deskReady.then((d) => {
      if (!d?.app || iconSet.current) return
      iconSet.current = true
      const url = drawIcon()
      if (url) d.app.dock.setIcon(url).catch(() => undefined)
    })
  }, [])
  const today = fmtMoney(Math.max(0, sts.today), s.baseCurrency, s.locale)
  const dueCount = due.length + soon.filter((u) => u.days <= 1 && !u.income).length
  useEffect(() => {
    void deskReady.then(async (d) => {
      if (!d?.app) return
      d.app.dock.setBadge(dueCount ? String(dueCount) : '').catch(() => undefined)
      if (d.tray && d.permissions) {
        const st = await d.permissions.state('menu-bar').catch(() => 'unavailable' as const)
        if (st === 'granted') d.tray.set({ title: `Hoy ${today}`, toolTip: 'Disponible para gastar hoy', click: () => void d.window?.show() }).catch(() => undefined)
      }
    })
  }, [today, dueCount])
  useEffect(() => {
    void deskReady.then(async (d) => {
      if (!d?.notification || !d.permissions) return
      const st = await d.permissions.state('notifications').catch(() => 'unavailable' as const)
      if (st !== 'granted') return
      const key = `caudal:v1:notified:${new Date().toDateString()}`
      try {
        if (localStorage.getItem(key)) return
      } catch {
        return
      }
      const tomorrow = soon.filter((u) => u.days === 1 && !u.income)
      if (!tomorrow.length) return
      const body =
        tomorrow.length === 1
          ? `Mañana ${tomorrow[0].card ? 'vence' : 'se cobra'} ${tomorrow[0].name}: ${fmtMoney(tomorrow[0].amount, tomorrow[0].currency, s.locale)}.`
          : `Mañana tienes ${tomorrow.length} pagos por ${fmtMoney(
              tomorrow.reduce((a, u) => a + u.base, 0),
              s.baseCurrency,
              s.locale,
            )}.`
      d.notification.show({ body }).catch(() => undefined)
      try {
        localStorage.setItem(key, '1')
      } catch {
        /* ignore */
      }
    })
  }, [soon, s.baseCurrency, s.locale])
  return null
}
