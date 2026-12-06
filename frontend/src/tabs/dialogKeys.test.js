import { describe, expect, it, vi } from 'vitest'
import { handleDialogKey } from './dialogKeys.js'

describe('overspend dialog keyboard handling', () => {
  const controls = () => [{ focus: vi.fn() }, { focus: vi.fn() }]

  it('wraps tab focus in both directions', () => {
    const items = controls()
    const event = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() }
    expect(handleDialogKey(event, { items, activeElement: items[1], close: vi.fn() })).toBe(true)
    expect(items[0].focus).toHaveBeenCalledOnce()
    expect(event.preventDefault).toHaveBeenCalledOnce()

    const backwards = { key: 'Tab', shiftKey: true, preventDefault: vi.fn() }
    expect(handleDialogKey(backwards, { items, activeElement: items[0], close: vi.fn() })).toBe(true)
    expect(items[1].focus).toHaveBeenCalledOnce()
  })

  it('closes on Escape and leaves interior tab movement alone', () => {
    const items = controls()
    const close = vi.fn()
    const escape = { key: 'Escape', preventDefault: vi.fn() }
    expect(handleDialogKey(escape, { items, activeElement: items[0], close })).toBe(true)
    expect(close).toHaveBeenCalledOnce()
    expect(escape.preventDefault).toHaveBeenCalledOnce()
    expect(handleDialogKey({ key: 'Tab', shiftKey: false, preventDefault: vi.fn() }, {
      items, activeElement: items[0], close,
    })).toBe(false)
  })
})
