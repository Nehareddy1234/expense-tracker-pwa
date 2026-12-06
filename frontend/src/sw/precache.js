const CORE_RUNTIME_ASSETS = [
  'wasm/ort-wasm-simd-threaded.wasm',
  'wasm/ort-wasm-simd-threaded.mjs',
]

export function createPrecacheManifest(bundleFiles) {
  const builtAssets = bundleFiles
    .filter((file) => !file.endsWith('.map') && !file.startsWith('models/') && !file.startsWith('assets/ort-wasm'))
    .map((file) => `./${file}`)

  return [...new Set([...builtAssets, ...CORE_RUNTIME_ASSETS.map((file) => `./${file}`)])]
}
