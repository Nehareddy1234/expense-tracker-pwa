import { describe, expect, it } from 'vitest'
import { filterExpenses } from './expenseHistory.js'

const expenses = [
  { id: 1, category_id: 2, category_name: 'Food', description: 'Coffee', expense_date: '2026-12-12' },
  { id: 2, category_id: 3, category_name: 'Travel', description: 'Bus pass', expense_date: '2026-12-10' },
  { id: 3, category_id: 2, category_name: 'Food', description: null, expense_date: '2026-11-30' },
]

describe('expense history filters', () => {
  it('filters by envelope and searches notes, envelope names, and dates', () => {
    expect(filterExpenses(expenses, { categoryId: '2' }).map((item) => item.id)).toEqual([1, 3])
    expect(filterExpenses(expenses, { query: 'coffee' }).map((item) => item.id)).toEqual([1])
    expect(filterExpenses(expenses, { query: 'travel' }).map((item) => item.id)).toEqual([2])
    expect(filterExpenses(expenses, { query: '2026-11' }).map((item) => item.id)).toEqual([3])
  })

  it('keeps all records for a blank query and returns no results for a non-match', () => {
    expect(filterExpenses(expenses, { query: '   ' })).toEqual(expenses)
    expect(filterExpenses(expenses, { query: 'rent' })).toEqual([])
  })
})
