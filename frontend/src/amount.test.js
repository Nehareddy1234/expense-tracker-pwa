import { describe, expect, it } from 'vitest'
import { fmt, paiseToText, toPaise } from './api.js'

describe('strict rupee-to-paise parsing', () => {
  it.each([
    ['0', 0], ['12', 1200], ['12.3', 1230], ['12.34', 1234],
    ['₹1,234.56', 123456], ['  1 234.05  ', 123405], ['-0.01', -1],
  ])('parses %s as integer paise', (text, paise) => expect(toPaise(text)).toBe(paise))

  it.each(['', 'abc', '1.239', '1.2.3', '1,23.00', '1,2345', '1e3', '.', '-'])
    ('rejects malformed or over-precise input %s', (text) => expect(Number.isNaN(toPaise(text))).toBe(true))

  it('rejects values outside JavaScript safe integer paise', () =>
    expect(Number.isNaN(toPaise('90071992547409.92'))).toBe(true))

  it('formats paise for display without floating point arithmetic', () => {
    expect(fmt(1234567890123)).toBe('₹12,34,56,78,901.23')
    expect(fmt(105)).toBe('₹1.05')
    expect(fmt(-5)).toBe('−₹0.05')
  })
})

describe('paiseToText exact input formatting', () => {
  it('formats signed integer paise without converting money through a float', () => {
    expect(paiseToText(1234567890123)).toBe('12345678901.23')
    expect(paiseToText(-5)).toBe('-0.05')
    expect(paiseToText(10)).toBe('0.10')
    expect(paiseToText(1.5)).toBe('')
  })
})
