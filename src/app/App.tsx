import { useEffect, useRef, useState } from 'react'
import { AppWindow, Cloud, CloudOff, Ellipsis, Eye, EyeOff, Info, LockKeyhole, Maximize2, Minimize2, MonitorDown, MonitorSmartphone, Plus, RefreshCw, Search, Settings, TriangleAlert, X } from 'lucide-react'
import { store, useData, useSettings, useStatus } from '../data/store'
import { go, openSheet, togglePrivacy, useRoute, useUI, type Route } from './state'
import { NAV, navOf } from './nav'
import { useThemeSync } from './theme'
import { Logo } from '../ui/Logo'
import { Toaster, toast } from '../ui/toast'
import { Confirm, type ConfirmReq } from '../ui/Confirm'
import { useFadeMore } from '../ui/useFadeMore'
import { Sheets } from '../features/Sheets'
import { DictationSetup } from '../features/Dictation'
import { DesktopBridge, installDesktop, useDesktop } from '../features/desktop'
import { canFullscreen, toggleFullscreen, useFullscreen } from '../features/fullscreen'
import { installApp, useInstall } from '../features/install'
import { downloadBackup, useLastBackup } from '../features/files'
import { setSyncInfo, useSync } from '../features/sync'
import { syncErrorText } from '../features/syncText'
import { WEB } from './target'
import { Onboarding } from '../features/Onboarding'
import { PinLock } from '../features/PinLock'
import { lockNow, useLocked, usePinOn } from '../features/pin'
import { Inicio } from '../screens/Inicio'
import { Movimientos } from '../screens/Movimientos'
import { Presupuesto } from '../screens/Presupuesto'
import { Tarjetas } from '../screens/Tarjetas'
import { Metas } from '../screens/Metas'
import { Recurrentes } from '../screens/Recurrentes'
import { Negocios } from '../screens/Negocios'
import { Mensualidades } from '../screens/Mensualidades'
import { Cuentas } from '../screens/Cuentas'
import { Reportes } from '../screens/Reportes'
import { Deudas } from '../screens/Deudas'
import { MeDeben } from '../screens/MeDeben'
import { Asistente } from '../screens/Asistente'
import { Ajustes } from '../screens/Ajustes'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

const addTx = () => openSheet({ kind: 'capture', mode: 'text' })
const search = () => openSheet({ kind: 'palette' })

// --- keyboard ---------------------------------------------------------------------------------

function typingIn(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

function useShortcuts(on: boolean) {
  const gAt = useRef(0)
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      const dialogOpen = !!document.querySelector('dialog[open]')
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (dialogOpen) return
        e.preventDefault()
        search()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || dialogOpen || typingIn(e.target)) return
      const k = e.key.toLowerCase()
      if (gAt.current && Date.now() - gAt.current < 1200) {
        gAt.current = 0
        const r = NAV.find((n) => n.key === k)
        if (r) {
          e.preventDefault()
          go(r.id)
        }
        return
      }
      if (k === 'g') {
        gAt.current = Date.now()
        return
      }
      if (k === 'n') {
        e.preventDefault()
        addTx()
      } else if (k === '/') {
        e.preventDefault()
        search()
      } else if (k === 'p') togglePrivacy()
      else if (k === 'f' && canFullscreen()) {
        e.preventDefault()
        void toggleFullscreen()
      } else if (e.key === '?') openSheet({ kind: 'shortcuts' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [on])
}

// --- chrome -----------------------------------------------------------------------------------------

function SyncLine() {
  const st = useStatus()
  const sync = useSync()
  const [icon, text, tone] = WEB
    ? sync.phase === 'off'
      ? [MonitorSmartphone, 'Guardado en tu dispositivo', 'text-mute']
      : sync.phase === 'idle'
        ? [Cloud, 'Sincronizado', 'text-mute']
        : sync.phase === 'offline'
          ? [CloudOff, 'Sin conexión', 'text-mute']
          : sync.phase === 'error'
            ? [TriangleAlert, 'No se pudo sincronizar', 'text-warn']
            : [RefreshCw, 'Sincronizando…', 'text-mute']
    : st.mode === 'local'
      ? [CloudOff, 'Solo en este navegador', 'text-mute']
      : st.readOnly
        ? [TriangleAlert, 'Solo lectura', 'text-warn']
        : st.pending
          ? [Cloud, 'Guardando…', 'text-mute']
          : st.confirmed
            ? [Cloud, 'Guardado en tu cuenta', 'text-mute']
            : [Cloud, 'Conectando…', 'text-mute']
  const I = icon
  return (
    <p className={`flex items-center gap-2 px-3 text-[13px] ${tone}`} role="status">
      <I size={16} aria-hidden="true" />
      {text}
    </p>
  )
}

/** Ways to use Caudal without Claude's bar on top: full screen, or the desktop app in its own window. */
function useWindowOptions() {
  const dk = useDesktop()
  const full = useFullscreen()
  return { dk, full, canFull: canFullscreen() && !dk.inApp }
}

const sideItem = 'flex min-h-[40px] short:min-h-[36px] items-center gap-3 rounded-full px-3.5 text-[14px] text-mute hover:bg-surface hover:text-ink'

function Sidebar({ route }: { route: Route }) {
  const ui = useUI()
  const pin = usePinOn()
  const inst = useInstall()
  const { dk, full, canFull } = useWindowOptions()
  const d = dk.d
  const navRef = useRef<HTMLElement>(null)
  // The sections share the height there is. On a screen too low for all of them the list scrolls: keep the one you are in
  // where you can see it.
  useFadeMore(navRef)
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [route])
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-divider bg-canvas px-3 py-5 short:py-3 lg:flex" aria-label="Barra lateral">
      <div className="mx-2 flex items-center justify-between">
        <button type="button" onClick={() => go('inicio')} className="flex items-center rounded-full" aria-label="Caudal, ir a Inicio">
          <Logo size={30} word />
        </button>
        {canFull ? (
          <button
            type="button"
            className="icon-btn -my-[7px] -mr-2 text-mute hover:text-ink"
            onClick={() => void toggleFullscreen()}
            aria-pressed={full}
            aria-label="Pantalla completa"
            aria-keyshortcuts="F"
            title="Pantalla completa (F)"
          >
            {full ? <Minimize2 size={19} aria-hidden="true" /> : <Maximize2 size={19} aria-hidden="true" />}
          </button>
        ) : null}
      </div>
      <button type="button" className="btn btn-primary mx-1 mt-6 short:mt-3" onClick={addTx}>
        <Plus size={18} aria-hidden="true" /> Agregar movimiento
      </button>
      <button
        type="button"
        onClick={search}
        aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
        className="mx-1 mt-3 flex min-h-[44px] short:mt-2 short:min-h-[40px] items-center gap-2 rounded-[12px] bg-surface px-3 text-left text-[14px] text-mute transition-colors hover:bg-raised"
      >
        <Search size={17} aria-hidden="true" />
        <span className="flex-1 truncate whitespace-nowrap">Buscar o anotar</span>
        <span className="kbd" aria-hidden="true">
          {isMac ? '⌘K' : 'Ctrl K'}
        </span>
      </button>
      <nav ref={navRef} aria-label="Secciones" className="fade-more -mx-1 mt-5 short:mt-3 flex flex-1 flex-col overflow-y-auto overscroll-contain px-1">
        <ul className="flex shrink-0 grow flex-col">
          {NAV.map((n) => {
            const on = route === n.id
            return (
              <li key={n.id} className="flex max-h-[46px] flex-[1_0_36px] py-px">
                <a
                  href={`#${n.id}`}
                  aria-current={on ? 'page' : undefined}
                  title={n.hint}
                  className={`flex flex-1 items-center gap-3 rounded-full px-3.5 text-[15px] transition-colors ${on ? 'bg-raised font-semibold text-ink' : 'text-mute hover:bg-surface hover:text-ink'}`}
                >
                  <n.icon size={20} aria-hidden="true" strokeWidth={on ? 2.2 : 1.9} />
                  {n.label}
                </a>
              </li>
            )
          })}
        </ul>
      </nav>
      <div className="mt-4 short:mt-0 flex flex-col gap-1 border-t border-divider pt-4 short:pt-2">
        <button type="button" onClick={togglePrivacy} aria-pressed={ui.privacy} aria-keyshortcuts="P" className={sideItem}>
          {ui.privacy ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          Ocultar montos
          <span className="kbd ml-auto" aria-hidden="true">
            P
          </span>
        </button>
        {d && dk.install === 'available' ? (
          <button type="button" onClick={() => void installDesktop(d, () => dk.setInstall('installed'))} className={sideItem}>
            <MonitorDown size={18} aria-hidden="true" /> Instalar como app
          </button>
        ) : d?.install.open && dk.install === 'installed' && !dk.inApp ? (
          <button type="button" onClick={() => void d.install.open?.()} className={sideItem}>
            <AppWindow size={18} aria-hidden="true" /> Abrir en su ventana
          </button>
        ) : WEB && inst.canPrompt && !inst.standalone ? (
          <button type="button" onClick={() => void installApp()} className={sideItem}>
            <MonitorDown size={18} aria-hidden="true" /> Instalar Caudal
          </button>
        ) : null}
        {pin ? (
          <button type="button" onClick={() => lockNow()} className={sideItem}>
            <LockKeyhole size={18} aria-hidden="true" /> Bloquear
          </button>
        ) : null}
        <div className="mt-2">
          <SyncLine />
        </div>
      </div>
    </aside>
  )
}

function TopBar() {
  const ui = useUI()
  const { full, canFull } = useWindowOptions()
  return (
    <header className="sticky top-0 z-30 border-b border-divider bg-canvas/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl lg:hidden">
      <div className="flex h-14 items-center gap-1 px-2">
        <button type="button" onClick={() => go('inicio')} className="flex min-h-[44px] items-center rounded-full px-2" aria-label="Caudal, ir a Inicio">
          <Logo size={28} word />
        </button>
        <div className="ml-auto flex items-center">
          <button type="button" className="icon-btn" onClick={search} aria-label="Buscar o anotar">
            <Search size={21} aria-hidden="true" />
          </button>
          <button type="button" className="icon-btn" onClick={togglePrivacy} aria-pressed={ui.privacy} aria-label="Ocultar montos">
            {ui.privacy ? <EyeOff size={21} aria-hidden="true" /> : <Eye size={21} aria-hidden="true" />}
          </button>
          {canFull ? (
            <button type="button" className="icon-btn" onClick={() => void toggleFullscreen()} aria-pressed={full} aria-label="Pantalla completa">
              {full ? <Minimize2 size={21} aria-hidden="true" /> : <Maximize2 size={21} aria-hidden="true" />}
            </button>
          ) : null}
          <button type="button" className="icon-btn" onClick={() => go('ajustes')} aria-label="Ajustes">
            <Settings size={21} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  )
}

const TABS: Route[] = ['inicio', 'movimientos', 'presupuesto']

function TabBar({ route }: { route: Route }) {
  const more = !TABS.includes(route)
  const item = (r: Route) => {
    const n = navOf(r)
    const on = route === r
    return (
      <li key={r} className="flex-1">
        <a href={`#${r}`} aria-current={on ? 'page' : undefined} className={`flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium ${on ? 'text-ink' : 'text-faint'}`}>
          <n.icon size={22} aria-hidden="true" strokeWidth={on ? 2.2 : 1.8} />
          {n.label}
        </a>
      </li>
    )
  }
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-divider bg-canvas/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Secciones">
      <ul className="mx-auto flex max-w-[560px] items-stretch">
        {item('inicio')}
        {item('movimientos')}
        <li className="flex flex-1 items-center justify-center">
          <button type="button" onClick={addTx} className="grid h-11 w-14 place-items-center rounded-full bg-pill text-on-pill transition-transform active:scale-95" aria-label="Agregar movimiento">
            <Plus size={24} aria-hidden="true" strokeWidth={2.4} />
          </button>
        </li>
        {item('presupuesto')}
        <li className="flex-1">
          <button
            type="button"
            onClick={() => openSheet({ kind: 'more' })}
            aria-current={more ? 'page' : undefined}
            className={`flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap ${more ? 'text-ink' : 'text-faint'}`}
          >
            <Ellipsis size={22} aria-hidden="true" strokeWidth={more ? 2.2 : 1.8} />
            {/* The longest name does not fit in a fifth of a phone at the size of the rest, and not at all in the narrowest ones. */}
            {more && navOf(route).label.length > 12 ? (
              <>
                <span className="text-[10px] leading-[16.5px] tracking-[-0.03em] max-[360px]:hidden">{navOf(route).label}</span>
                <span className="min-[360px]:hidden">Más</span>
              </>
            ) : (
              <span>{more ? navOf(route).label : 'Más'}</span>
            )}
          </button>
        </li>
      </ul>
    </nav>
  )
}

function Banner({ tone, children, onClose }: { tone: 'info' | 'warn'; children: React.ReactNode; onClose?: () => void }) {
  const I = tone === 'warn' ? TriangleAlert : Info
  return (
    <div className={`mb-4 flex items-start gap-3 rounded-[16px] px-4 py-3 text-[14px] ${tone === 'warn' ? 'bg-warn/12' : 'bg-surface'}`}>
      <I size={18} className={`mt-0.5 shrink-0 ${tone === 'warn' ? 'text-warn' : 'text-link'}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
      {onClose ? (
        <button type="button" className="icon-btn -my-2.5 -mr-2" onClick={onClose} aria-label="Cerrar aviso">
          <X size={18} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

const DAY = 86_400_000

/** The web app's nudges, one at a time: install it, then keep a backup now and then. */
function WebNudge() {
  const s = useSettings()
  const data = useData()
  const inst = useInstall()
  const last = useLastBackup()
  const sync = useSync()
  const [hidden, setHidden] = useState(() => ({
    install: localGet('caudal:install-hide') === '1',
    backup: Number(localGet('caudal:backup-snooze')) > Date.now(),
  }))
  const now = Date.now()
  if (sync.phase === 'off' && sync.error === 'gone')
    return (
      <Banner tone="warn" onClose={() => setSyncInfo({ error: null })}>
        {syncErrorText('gone')}
      </Banner>
    )
  if (!inst.standalone && !inst.installed && (inst.canPrompt || inst.ios) && !hidden.install)
    return (
      <Banner
        tone="info"
        onClose={() => {
          setHidden({ ...hidden, install: true })
          localSet('caudal:install-hide', '1')
        }}
      >
        <strong className="font-semibold">Instala Caudal.</strong> Se abre como una app, sin la barra del navegador.{' '}
        {inst.canPrompt ? (
          <button type="button" className="link font-semibold" onClick={() => void installApp()}>
            Instalar
          </button>
        ) : (
          'En Safari, toca Compartir y elige agregarla a la pantalla de inicio.'
        )}
      </Banner>
    )
  // Remind once there is something worth keeping: no backup in a month, or none yet after a week of use.
  // Synced devices hold copies of each other, so once a quarter is enough.
  const synced = sync.phase !== 'off'
  const due = last === null ? now - s.createdAt > (synced ? 30 : 7) * DAY : now - last > (synced ? 90 : 30) * DAY
  if (!s.demo && data.txs.length >= 10 && due && !hidden.backup)
    return (
      <Banner
        tone="info"
        onClose={() => {
          setHidden({ ...hidden, backup: true })
          localSet('caudal:backup-snooze', String(now + 14 * DAY))
        }}
      >
        <strong className="font-semibold">Guarda una copia.</strong>{' '}
        {synced
          ? 'La sincronización también copia lo que borras: un respaldo te protege de un error.'
          : 'Tus datos viven solo en este dispositivo: si lo pierdes o cambias de teléfono, el respaldo es lo que te queda.'}{' '}
        <button type="button" className="link font-semibold" onClick={() => void downloadBackup()}>
          Descargar respaldo
        </button>
      </Banner>
    )
  return null
}

function Banners() {
  const st = useStatus()
  const s = useSettings()
  const [hideLocal, setHideLocal] = useState(() => sessionStorageGet('caudal:local-ok') === '1')
  const [ask, setAsk] = useState<ConfirmReq | null>(null)
  return (
    <>
      {st.readOnly ? (
        <Banner tone="warn">Esta vista ya no permite guardar cambios. Puedes consultar tus datos, pero lo que edites no se guardará.</Banner>
      ) : null}
      {st.slow && !st.confirmed ? <Banner tone="info">Conectar con tu cuenta está tardando más de lo normal. Te mostramos lo último guardado en este dispositivo.</Banner> : null}
      {st.mode === 'local' && !WEB && !hideLocal ? (
        <Banner
          tone="info"
          onClose={() => {
            setHideLocal(true)
            sessionStorageSet('caudal:local-ok', '1')
          }}
        >
          <strong className="font-semibold">Modo local.</strong> Tus datos se guardan solo en este navegador. Abre Caudal dentro de Claude para guardarlos en tu cuenta.
        </Banner>
      ) : null}
      {s.demo ? (
        <Banner tone="info">
          <span className="mr-2">Estás explorando Caudal con datos de ejemplo.</span>
          <button
            type="button"
            className="link font-semibold"
            onClick={() =>
              setAsk({
                title: 'Empezar con tus datos',
                body: 'Se borran las cuentas, movimientos, metas, clientes, el negocio y las deudas de ejemplo, y configuras Caudal con tus datos reales.',
                label: 'Borrar ejemplo y empezar',
                danger: true,
                run: () => void store.wipe(),
              })
            }
          >
            Empezar con mis datos
          </button>
        </Banner>
      ) : null}
      {WEB ? <WebNudge /> : null}
      {ask ? <Confirm req={ask} onClose={() => setAsk(null)} /> : null}
    </>
  )
}

function localGet(k: string) {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
function localSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* ignore */
  }
}
function sessionStorageGet(k: string) {
  try {
    return sessionStorage.getItem(k)
  } catch {
    return null
  }
}
function sessionStorageSet(k: string, v: string) {
  try {
    sessionStorage.setItem(k, v)
  } catch {
    /* ignore */
  }
}

// --- screens ----------------------------------------------------------------------------------------

function Screen({ route }: { route: Route }) {
  const ui = useUI()
  switch (route) {
    case 'movimientos':
      return <Movimientos key={ui.filterSeq} />
    case 'presupuesto':
      return <Presupuesto />
    case 'tarjetas':
      return <Tarjetas />
    case 'metas':
      return <Metas />
    case 'recurrentes':
      return <Recurrentes />
    case 'negocios':
      return <Negocios />
    case 'mensualidades':
      return <Mensualidades />
    case 'cuentas':
      return <Cuentas />
    case 'reportes':
      return <Reportes />
    case 'deudas':
      return <Deudas />
    case 'medeben':
      return <MeDeben />
    case 'asistente':
      return <Asistente />
    case 'ajustes':
      return <Ajustes />
    default:
      return <Inicio />
  }
}

function Splash() {
  const st = useStatus()
  return (
    <div className="grid min-h-dvh place-items-center px-6" aria-busy="true">
      <div className="flex flex-col items-center text-center">
        <Logo size={56} />
        <p className="mt-5 text-[15px] text-mute" role="status">
          {st.slow ? 'Está tardando más de lo normal. Seguimos conectando…' : 'Cargando tus datos…'}
        </p>
      </div>
    </div>
  )
}

// --- app -----------------------------------------------------------------------------------------------

export function App() {
  const st = useStatus()
  const s = useSettings()
  const data = useData()
  const ui = useUI()
  const route = useRoute()
  const locked = useLocked()
  const mainRef = useRef<HTMLElement>(null)
  const firstRoute = useRef(true)
  const onboarded = !!data.settings?.onboarded
  const live = st.ready && onboarded && !locked

  useThemeSync(s.theme)
  useShortcuts(live)

  useEffect(() => {
    document.documentElement.classList.toggle('privacy-on', ui.privacy)
  }, [ui.privacy])

  useEffect(() => {
    document.title = route === 'inicio' ? 'Caudal' : `${navOf(route).label} · Caudal`
    if (firstRoute.current) {
      firstRoute.current = false
      return
    }
    // Move focus to the new screen so keyboard and screen-reader users start there.
    mainRef.current?.focus({ preventScroll: true })
  }, [route])

  if (locked) return <PinLock />
  if (!st.ready) return <Splash />
  if (!onboarded)
    return (
      <>
        <Onboarding />
        <Toaster />
      </>
    )

  return (
    <>
      <a
        href="#main"
        className="skip-link"
        onClick={(e) => {
          // The hash names the screen: following this link would leave it.
          e.preventDefault()
          mainRef.current?.focus()
        }}
      >
        Saltar al contenido
      </a>
      <Sidebar route={route} />
      <TopBar />
      <div className="lg:pl-[248px]">
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="mx-auto w-full max-w-[1240px] px-4 pt-5 pb-[calc(var(--tabbar)+32px)] outline-none sm:px-6 lg:px-10 lg:pt-10 lg:pb-16"
        >
          <Banners />
          <Screen route={route} />
        </main>
      </div>
      <TabBar route={route} />
      <Sheets />
      {WEB ? <DictationSetup /> : null}
      <DesktopBridge />
      <Toaster />
    </>
  )
}

/** Viewer-facing words for a write the store gave up on. */
export function writeErrorText(code: string): string {
  if (code === 'revoked' || code === 'not_granted') return 'Esta vista ya no permite guardar cambios. Descarga un respaldo en Ajustes para no perder nada.'
  if (code === 'resource_exhausted') return 'Se llenó el espacio de tu cuenta y algunos cambios no se guardaron. Descarga un respaldo en Ajustes y borra lo que ya no uses.'
  if (code === 'invalid_argument') return 'Un cambio no se pudo guardar. Acorta la nota o el adjunto e intenta de nuevo.'
  if (code === 'local_full') return 'Este navegador no dejó guardar tus últimos cambios. Descarga un respaldo en Ajustes y libera espacio en el dispositivo.'
  return 'No se pudo guardar un cambio. Revisa tu conexión e intenta de nuevo.'
}
export const reportWriteError = (code: string) => toast(writeErrorText(code), { tone: 'error', ms: 6000 })
