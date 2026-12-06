import { describe, expect, it } from 'vitest'
import { capacityPaise, planRebalance } from './optimizer.js'
import parityCases from '../../../shared/optimizer-parity.json'

describe('integer paise optimizer', () => {
  it('uses an exact integer capacity without floating multiplication', () => {
    expect(capacityPaise({ balance_paise: 9_007_199_254_740_991, flexibility_pct: 33 })).toBe(2_972_375_754_064_527)
  })

  it('prefers lower pain and preserves the requested total exactly', () => {
    const donors = [
      { id: 1, balance_paise: 1001, flexibility_pct: 100, pain: 3 },
      { id: 2, balance_paise: 997, flexibility_pct: 33, pain: 4 },
    ]
    const plan = planRebalance(1000, donors)
    expect(plan.feasible).toBe(true)
    expect(plan.moves.reduce((sum, [, paise]) => sum + paise, 0)).toBe(1000)
    expect(plan.moves).toEqual([[1, 1000]])
    expect(Number.isInteger(plan.total_pain)).toBe(true)
  })

  it('settles tied donors by capacity and then stable category id', () => {
    const plan = planRebalance(2500, [
      { id: 4, balance_paise: 2000, flexibility_pct: 100, pain: 2 },
      { id: 2, balance_paise: 2000, flexibility_pct: 100, pain: 2 },
      { id: 1, balance_paise: 2000, flexibility_pct: 100, pain: 2 },
    ])
    expect(plan.moves).toEqual([[1, 2000], [2, 500]])
  })

  it('handles empty envelopes and zero flexibility as infeasible', () => {
    expect(planRebalance(1, [
      { id: 1, balance_paise: 0, flexibility_pct: 100, pain: 1 },
      { id: 2, balance_paise: 500, flexibility_pct: 0, pain: 2 },
    ])).toMatchObject({ feasible: false, moves: [] })
  })

  it('rejects unsafe or fractional paise inputs', () => {
    expect(() => planRebalance(1.5, [])).toThrow(/safe integer paise/)
    expect(() => planRebalance(Number.MAX_SAFE_INTEGER + 1, [])).toThrow(/safe integer paise/)
  })

  it.each(parityCases)('matches the backend shared case: $name', (sample) => {
    const result = planRebalance(sample.deficit_paise, sample.donors)
    expect(result.moves).toEqual(sample.moves)
    expect(result.total_pain).toBe(sample.total_pain)
    expect(result.pain_score).toBe(sample.pain_score)
  })
})
