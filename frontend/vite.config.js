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

// base './' + outDir '../docs': GitHub Pages serves the app from
// https://<user>.github.io/<repo>/ at any subpath.
export default defineConfig({
  plugins: [react(), serviceWorkerPrecache()],
  base: './',
  build: {
    outDir: '../docs',
    emptyOutDir: true,
  },
})
