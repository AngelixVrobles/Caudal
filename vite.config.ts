import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { webApp } from './tools/web-app.ts'

// `vite build`: the artifact that runs inside Claude (dist).
// `vite build --mode web`: the standalone web app, installable from the browser (dist-web).
export default defineConfig(({ mode }) => {
  const web = mode === 'web'
  return {
    base: './',
    publicDir: web ? 'web' : 'public',
    plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss(), web && webApp()],
    build: {
      outDir: web ? 'dist-web' : 'dist',
      target: 'es2022',
      // Fonts (≈73 KB) ride inside the CSS so they never depend on a second request.
      assetsInlineLimit: 60_000,
      chunkSizeWarningLimit: 900,
    },
  }
})
