import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { createPrecacheManifest } from './precache.js'

describe('service worker precache manifest', () => {
  it('includes hashed app assets and runtime files but excludes large local models and source maps', () => {
    expect(createPrecacheManifest([
      'assets/index-a1.js',
      'assets/index-a1.css',
      'assets/whisper.worker-b2.js',
      'assets/ort-wasm-simd-threaded.asyncify-c3.wasm',
      'assets/index-a1.js.map',
      'models/whisper-tiny/onnx/encoder.onnx',
    ])).toEqual([
      './assets/index-a1.js',
      './assets/index-a1.css',
      './assets/whisper.worker-b2.js',
      './wasm/ort-wasm-simd-threaded.wasm',
      './wasm/ort-wasm-simd-threaded.mjs',
    ])
  })

  it('installs the shell and generated assets into a versioned cache', async () => {
    const listeners = {}
    const addAll = vi.fn()
    const fetchManifest = vi.fn(async () => ({ ok: true, json: async () => ['./assets/app-a1.js'] }))
    const workerSource = await readFile(new URL('../../public/sw.js', import.meta.url), 'utf8')
    const self = { addEventListener: (name, listener) => { listeners[name] = listener } }
    const caches = { open: vi.fn(async () => ({ addAll })) }
    runInNewContext(workerSource, { self, caches, fetch: fetchManifest })

    let installWork
    listeners.install({ waitUntil: (promise) => { installWork = promise } })
    await installWork

    expect(caches.open).toHaveBeenCalledWith('expense-tracker-v6')
    expect(fetchManifest).toHaveBeenCalledWith('./precache-manifest.json', { cache: 'no-store' })
    expect(addAll).toHaveBeenCalledWith([
      './', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
      './assets/app-a1.js',
    ])
  })
})
