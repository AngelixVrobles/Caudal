import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './',
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss()],
  build: {
    target: 'es2022',
    // Fonts (≈73 KB) ride inside the CSS so they never depend on a second request.
    assetsInlineLimit: 60_000,
    chunkSizeWarningLimit: 900,
  },
})
