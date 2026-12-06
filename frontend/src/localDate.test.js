import { describe, expect, it } from 'vitest'
import { localDateText } from './api.js'

describe('device-local calendar dates', () => {
  it('keeps a local midnight on its displayed calendar day', () => {
    const date = new Date(2026, 10, 29, 0, 15)
    const expected = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    expect(localDateText(date)).toBe(expected)
  })
})
