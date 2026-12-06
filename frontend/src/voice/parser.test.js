import { describe, expect, it } from 'vitest'
import { parseSpokenExpense } from './parser.js'

const NOW = new Date(2026, 10, 29, 12)
const CATEGORIES = [
  { id: 1, name: 'Food', keywords: ['chai', 'coffee', 'snacks', 'canteen'] },
  { id: 2, name: 'Travel', keywords: ['cab', 'auto', 'metro', 'taxi'] },
  { id: 3, name: 'Shopping', keywords: ['clothes', 'shoes'] },
]

describe('parseSpokenExpense rule table', () => {
  it.each([
    ['₹250 chai', 25000, 1, '2026-11-29'],
    ['rs 12.50 lunch', 1250, null, '2026-11-29'],
    ['rupees 100 taxi', 10000, 2, '2026-11-29'],
    ['25k shopping', 2500000, 3, '2026-11-29'],
    ['1.5k coffee', 150000, 1, '2026-11-29'],
    ['2 lakh clothes', 20000000, 3, '2026-11-29'],
    ['two fifty chai', 25000, 1, '2026-11-29'],
    ['one twenty five coffee', 12500, 1, '2026-11-29'],
    ['two hundred fifty snacks', 25000, 1, '2026-11-29'],
    ['one thousand two hundred fifty taxi', 125000, 2, '2026-11-29'],
    ['five lakh shoes', 50000000, 3, '2026-11-29'],
    ['do sau pachaas chai', 25000, 1, '2026-11-29'],
    ['ek sau bees paanch snacks', 12500, 1, '2026-11-29'],
    ['pachhas chai', 5000, 1, '2026-11-29'],
    ['सौ chai', 10000, 1, '2026-11-29'],
    ['दो सौ पचास chai', 25000, 1, '2026-11-29'],
    ['aaj 42 coffee', 4200, 1, '2026-11-29'],
    ['50 cab yesterday', 5000, 2, '2026-11-28'],
    ['₹75 chai day before yesterday', 7500, 1, '2026-11-27'],
    ['₹20 auto parso', 2000, 2, '2026-11-27'],
    ['₹60 snacks kal', 6000, 1, '2026-11-28'],
    ['100 metro friday', 10000, 2, '2026-11-27'],
    ['₹100 taxi saturday', 10000, 2, '2026-11-28'],
    ['₹10 coffee sunday', 1000, 1, '2026-11-29'],
    ['₹11 coffee monday', 1100, 1, '2026-11-23'],
    ['₹12 taxi tuesday', 1200, 2, '2026-11-24'],
    ['₹13 cab wednesday', 1300, 2, '2026-11-25'],
    ['₹14 metro thursday', 1400, 2, '2026-11-26'],
    ['bought chai for ₹35 today', 3500, 1, '2026-11-29'],
    ['₹35 coffee', 3500, 1, '2026-11-29'],
    ['₹45 snacks', 4500, 1, '2026-11-29'],
    ['₹55 canteen', 5500, 1, '2026-11-29'],
    ['₹65 shopping clothes', 6500, 3, '2026-11-29'],
  ])('parses "%s"', (phrase, amountPaise, categoryId, date) => {
    const parsed = parseSpokenExpense(phrase, CATEGORIES, NOW)
    expect(parsed).toMatchObject({ amountPaise, categoryId, date })
    expect(Number.isSafeInteger(parsed.amountPaise)).toBe(true)
  })

  it('returns no amount for garbage and preserves it as a note', () => {
    expect(parseSpokenExpense('hello nothing here', CATEGORIES, NOW)).toMatchObject({
      amountPaise: null, categoryId: null, date: '2026-11-29', note: 'hello nothing here', confidence: 0,
    })
  })
  it('leaves ambiguous category matches unassigned', () => {
    const categories = [...CATEGORIES, { id: 9, name: 'Cafe', keywords: ['chai'] }]
    expect(parseSpokenExpense('₹20 chai', categories, NOW).categoryId).toBeNull()
  })
  it('does not create paise for malformed or unsafe amounts', () => {
    expect(parseSpokenExpense('₹1.239 chai', CATEGORIES, NOW).amountPaise).toBeNull()
    expect(parseSpokenExpense('999999999999999999999 rupees', CATEGORIES, NOW).amountPaise).toBeNull()
  })
  it.each([
    ['some unrelated garbage', CATEGORIES, null, null],
    ['a coffee', CATEGORIES, null, 1],
    ['₹20 chai', [...CATEGORIES, { id: 9, name: 'Cafe', voice_keywords: ['chai'] }], 2000, null],
    ['99999999999999 rupees', CATEGORIES, null, null],
    ['do sau pachaas chai', CATEGORIES, 25000, 1],
  ])('handles edge phrase "%s" in table cases', (phrase, categories, amountPaise, categoryId) => {
    expect(parseSpokenExpense(phrase, categories, NOW)).toMatchObject({ amountPaise, categoryId })
  })
  it('returns remaining words as the expense note', () => {
    expect(parseSpokenExpense('bought coffee for ₹45 today', CATEGORIES, NOW).note).toBe('coffee')
  })
})
