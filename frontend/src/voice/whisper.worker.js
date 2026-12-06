import { env, pipeline } from '@huggingface/transformers'

let transcriberPromise

async function getTranscriber() {
  if (!transcriberPromise) {
    env.allowLocalModels = true
    env.allowRemoteModels = false
    env.localModelPath = new URL('../models/', self.location.href).href
    env.useBrowserCache = true
    env.useWasmCache = true
    env.cacheKey = 'expense-tracker-whisper-tiny-v1'
    env.backends.onnx.wasm.wasmPaths = {
      wasm: new URL('../wasm/ort-wasm-simd-threaded.wasm', self.location.href).href,
      mjs: new URL('../wasm/ort-wasm-simd-threaded.mjs', self.location.href).href,
    }
    env.backends.onnx.wasm.numThreads = 1
    env.backends.onnx.wasm.proxy = false
    transcriberPromise = pipeline('automatic-speech-recognition', 'whisper-tiny', {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: (progress) => self.postMessage({ type: 'progress', progress }),
    })
  }
  return transcriberPromise
}

self.addEventListener('message', async (event) => {
  const { type } = event.data || {}
  try {
    if (type === 'load') {
      await getTranscriber()
      self.postMessage({ type: 'ready' })
    } else if (type === 'transcribe') {
      const transcriber = await getTranscriber()
      const audio = new Float32Array(event.data.audio)
      const result = await transcriber(audio)
      self.postMessage({ type: 'transcript', text: result.text || '' })
    }
  } catch (error) {
    if (type === 'load') transcriberPromise = undefined
    self.postMessage({ type: 'error', message: error?.message || 'Local Whisper could not load.' })
  }
})
