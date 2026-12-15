import { defineConfig, type Plugin } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { webApp } from './tools/web-app.ts'

// Modules only the web app loads (each through a dynamic import): the Claude API client, which the
// artifact replaces with Claude's own sampling, and the device sync. The artifact gets an empty stand-in.
const WEB_ONLY = /^\.{1,2}\/(?:.*\/)?(claudeApi|syncEngine)(?:\.ts)?$/

function webOnly(): Plugin {
  return {
    name: 'caudal:web-only',
    enforce: 'pre',
    resolveId(id) {
      const m = WEB_ONLY.exec(id)
      return m ? `\0web-only:${m[1]}` : null
    },
    load(id) {
      return id.startsWith('\0web-only:') ? 'export {}' : null
    },
  }
}

// `vite build`: the artifact that runs inside Claude (dist).
// `vite build --mode web`: the standalone web app, installable from the browser (dist-web).
export default defineConfig(({ mode }) => {
  const web = mode === 'web'
  return {
    base: './',
    publicDir: web ? 'web' : 'public',
    plugins: [!web && webOnly(), react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss(), web && webApp()],
    build: {
      outDir: web ? 'dist-web' : 'dist',
      target: 'es2022',
      // Fonts (≈73 KB) ride inside the CSS so they never depend on a second request.
      assetsInlineLimit: 60_000,
      chunkSizeWarningLimit: 900,
    },
  }
})
