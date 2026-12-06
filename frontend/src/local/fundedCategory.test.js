import { describe, expect, it } from 'vitest'
import { validateBalanceMoveAmounts, validateFundedAmounts } from './engine.js'

const valid = () => ({ budget_paise: 300, funding: [
  { category_id: 1, amount_paise: 100 }, { category_id: 2, amount_paise: 200 },
] })

describe('offline funded envelope money validation', () => {
  it('accepts multiple source amounts that conserve integer paise exactly', () => {
    expect(validateFundedAmounts(valid())).toBe(true)
  })

  it('rejects decimal paise, repeated donors and a non-conserving sum', () => {
    expect(() => validateFundedAmounts({ ...valid(), funding: [{ category_id: 1, amount_paise: 100.5 }] })).toThrow(/integer paise/)
    expect(() => validateFundedAmounts({ ...valid(), funding: [{ category_id: 1, amount_paise: 100 }, { category_id: 1, amount_paise: 200 }] })).toThrow(/only once/)
    expect(() => validateFundedAmounts({ ...valid(), budget_paise: 301 })).toThrow(/sum exactly/)
  })
})

describe('offline envelope balance adjustments', () => {
  it('requires the selected integer-paise moves to equal the target balance change', () => {
    expect(validateBalanceMoveAmounts(0, 350, [{ category_id: 1, amount_paise: 100 }, { category_id: 2, amount_paise: 250 }])).toBe(350)
    expect(validateBalanceMoveAmounts(600, 100, [{ category_id: 3, amount_paise: 500 }])).toBe(-500)
    expect(validateBalanceMoveAmounts(-200, 100, [{ category_id: 3, amount_paise: 300 }])).toBe(300)
    expect(() => validateBalanceMoveAmounts(600, 100, [{ category_id: 3, amount_paise: 499 }])).toThrow(/exactly/)
    expect(() => validateBalanceMoveAmounts(600, 100, [{ category_id: 3, amount_paise: 250.5 }])).toThrow(/integer paise/)
  })
})
