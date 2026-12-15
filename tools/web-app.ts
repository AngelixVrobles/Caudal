import type { Plugin } from 'vite'
import vercel from '../vercel.json' with { type: 'json' }

/**
 * The standalone web app (`vite build --mode web`): an installable app that works without a connection.
 * - index.html loses the Claude-only tags and gains the manifest, icons and phone tags.
 * - sw.js keeps a copy of the app on the device.
 * - vercel.json (the one at the project root, copied here for folder deploys) sets the security headers.
 *   Its Content-Security-Policy allows the one inline script (the theme, read before paint) by hash: the build
 *   stops if the script changes and the hash in vercel.json no longer matches.
 */

const DESCRIPTION =
  'Controla tus finanzas: cuánto puedes gastar hoy, presupuesto, metas, suscripciones y proyección de saldo. Tus datos se quedan en tu dispositivo.'

/** Files in web/, copied as they are. */
const PUBLIC = ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'maskable-512.png', 'apple-touch-icon.png', 'favicon-32.png']

const HEAD = `    <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="icon" href="./icon.svg" type="image/svg+xml" />
    <link rel="icon" href="./favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="apple-touch-icon" href="./apple-touch-icon.png" />
    <meta name="application-name" content="Caudal" />
    <meta name="apple-mobile-web-app-title" content="Caudal" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black" />
    <meta name="format-detection" content="telephone=no" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="Caudal" />
    <meta property="og:description" content="${DESCRIPTION}" />`

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}
const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

function serviceWorker(version: string, files: string[]): string {
  return `// Caudal: keeps a copy of the app on this device, so it opens without a connection. Generated at build time.
const CACHE = 'caudal-${version}'
const FILES = ${JSON.stringify(files)}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('caudal-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The page: from the network when it answers in time, else the copy kept with this version.
function network(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    fetch(request).then(
      (res) => {
        clearTimeout(timer)
        resolve(res)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  // The sync server's answers are never kept: they change with every device's edits.
  if (url.pathname.includes('/api/')) return
  if (req.mode === 'navigate') {
    event.respondWith(
      network(req, 4000).catch(() => caches.match('./', { cacheName: CACHE }).then((hit) => hit || Response.error())),
    )
    return
  }
  // Scripts, styles and icons carry their version in the cache: the kept copy first.
  event.respondWith(caches.match(req, { cacheName: CACHE, ignoreSearch: true }).then((hit) => hit || fetch(req)))
})
`
}

export function webApp(): Plugin {
  return {
    name: 'caudal-web-app',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const out = html
          .replace(/\n\s*<meta name="claude:search"[^>]*>/, '')
          .replace(/\n\s*<script type="application\/json" id="claude-artifacts-manifest">[\s\S]*?<\/script>/, '')
          .replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${DESCRIPTION}" />`)
          .replace(/\n\s*<\/head>/, `\n${HEAD}\n  </head>`)
        if (out.includes('claude')) throw new Error('index.html still mentions Claude')
        return out
      },
    },
    async generateBundle(_, bundle) {
      const page = bundle['index.html']
      if (!page || page.type !== 'asset') return this.error('index.html is missing from the bundle')
      const html = typeof page.source === 'string' ? page.source : new TextDecoder().decode(page.source)
      // Every inline script must be allowed by its hash; scripts with a src load from 'self'.
      const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
      const hashes = await Promise.all(inline.map(async (s) => base64(await sha256(s))))
      const csp = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')?.value ?? ''
      const missing = hashes.filter((h) => !csp.includes(`'sha256-${h}'`))
      if (missing.length) return this.error(`vercel.json: add 'sha256-${missing[0]}' to script-src in the Content-Security-Policy (an inline script in index.html changed).`)
      const built = Object.keys(bundle).filter((f) => f !== 'index.html')
      const files = ['./', ...built.sort(), ...PUBLIC]
      const version = hex(await sha256(html + files.join('\n'))).slice(0, 12)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorker(version, files) })
      // Deploying the built folder by itself (vercel deploy dist-web) needs only the headers.
      this.emitFile({ type: 'asset', fileName: 'vercel.json', source: `${JSON.stringify({ headers: vercel.headers }, null, 2)}\n` })
    },
  }
}
