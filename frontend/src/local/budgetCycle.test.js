import { describe, expect, it } from 'vitest'
import { getBudgetCycleWindow, summarizeBudgetCycle } from './budgetCycle.js'

describe('income-anchored budget cycle', () => {
  it('uses the most recent past income date as the monthly anchor', () => {
    expect(getBudgetCycleWindow([
      { income_date: '2026-10-11' }, { income_date: '2026-11-11' }, { income_date: '2026-12-11' },
    ], new Date(2026, 10, 29))).toEqual({ start: '2026-11-11', end: '2026-12-10', daysRemaining: 12 })
  })

  it('clamps a 31st anchor to short months then returns to the original day', () => {
    expect(getBudgetCycleWindow([{ income_date: '2026-01-31' }], new Date(2026, 1, 14)))
      .toMatchObject({ start: '2026-01-31', end: '2026-02-27' })
    expect(getBudgetCycleWindow([{ income_date: '2026-01-31' }], new Date(2026, 2, 30)))
      .toMatchObject({ start: '2026-02-28', end: '2026-03-30' })
  })

  it('returns no cycle until an income exists', () => {
    expect(getBudgetCycleWindow([], new Date(2026, 0, 1))).toBeNull()
  })

  it('summarizes only cycle records and keeps all calculations in integer paise', () => {
    expect(summarizeBudgetCycle(
      [{ income_date: '2026-11-11', amount_paise: 1500000 }],
      [{ expense_date: '2026-11-28', amount_paise: 1105000 }, { expense_date: '2026-10-30', amount_paise: 50000 }],
      395000,
      new Date(2026, 10, 29),
    )).toEqual({
      start: '2026-11-11', end: '2026-12-10', daysRemaining: 12,
      income_paise: 1500000, spent_paise: 1105000, available_paise: 395000,
      safe_to_spend_per_day_paise: 32916,
    })
  })
})
