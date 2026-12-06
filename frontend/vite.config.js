import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createPrecacheManifest } from './src/sw/precache.js'

function serviceWorkerPrecache() {
  return {
    name: 'service-worker-precache',
    generateBundle(_options, bundle) {
      const manifest = createPrecacheManifest(Object.keys(bundle))
      this.emitFile({
        type: 'asset',
        fileName: 'precache-manifest.json',
        source: JSON.stringify(manifest),
      })
    },
  }
}

// GitHub Pages builds to ../docs; Vercel keeps its output inside frontend.
export default defineConfig({
  plugins: [react(), serviceWorkerPrecache()],
  base: './',
  build: {
    outDir: process.env.VERCEL === '1' ? 'dist' : '../docs',
    emptyOutDir: true,
  },
})
