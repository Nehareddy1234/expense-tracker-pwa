// Same surface as before (api.get/post/put/del on /api/* paths), but requests
// are served by the in-browser SQLite engine instead of fetch/uvicorn.

import { handle, ApiError } from './local/engine.js'

async function j(method, path, body) {
  try {
    return await handle(method, path, body)
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new Error(`Local DB error: ${e.message}`)
  }
}

export const api = {
  get: (p) => j('GET', p),
  post: (p, b) => j('POST', p, b ?? null),
  put: (p, b) => j('PUT', p, b),
  del: (p) => j('DELETE', p),
}

export const fmt = (paise) => {
  if (!Number.isSafeInteger(paise)) return '—'
  const neg = paise < 0
  const amount = Math.abs(paise)
  const rupees = BigInt(Math.floor(amount / 100)).toLocaleString('en-IN')
  const cents = amount % 100
  const fraction = cents ? `.${String(cents).padStart(2, '0').replace(/0$/, '')}` : ''
  return `${neg ? '−' : ''}₹${rupees}${fraction}`
}

export const paiseToText = (paise) => {
  if (!Number.isSafeInteger(paise)) return ''
  const sign = paise < 0 ? '-' : ''
  const amount = Math.abs(paise)
  return `${sign}${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, '0')}`
}

export const toPaise = (str) => {
  const raw = String(str).trim().replace(/[₹\s]/g, '')
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(raw)) return NaN
  const negative = raw.startsWith('-')
  const unsigned = (negative ? raw.slice(1) : raw).replaceAll(',', '')
  const [rupees, paise = ''] = unsigned.split('.')
  const amount = BigInt(rupees) * 100n + BigInt(paise.padEnd(2, '0') || '0')
  const signed = negative ? -amount : amount
  return signed <= BigInt(Number.MAX_SAFE_INTEGER) && signed >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(signed) : NaN
}

export const localDateText = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
export const today = () => localDateText(new Date())
