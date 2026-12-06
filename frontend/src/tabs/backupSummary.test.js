import { describe, expect, it } from 'vitest'
import { TABLES } from '../local/schema.js'
import { summarizeBackup } from './backupSummary.js'

function backupWith(overrides = {}) {
  return {
    exported_at: '2026-12-06T12:00:00.000Z',
    tables: Object.fromEntries(TABLES.map((table) => [table, []])),
    ...overrides,
  }
}

describe('backup preview summary', () => {
  it('shows friendly record labels, counts, and export date', () => {
    const payload = backupWith({
      tables: {
        ...backupWith().tables,
        categories: [{ id: 1 }, { id: 2 }],
        income_allocations: [{ id: 1 }],
      },
    })

    const summary = summarizeBackup(payload)

    expect(summary.exportedAt).toBe('2026-12-06T12:00:00.000Z')
    expect(summary.counts.find(({ table }) => table === 'categories')).toMatchObject({ label: 'Envelopes', count: 2 })
    expect(summary.counts.find(({ table }) => table === 'income_allocations')).toMatchObject({ label: 'Income splits', count: 1 })
    expect(summary.isEmpty).toBe(false)
  })

  it('identifies an empty backup so the UI can require an explicit clear confirmation', () => {
    expect(summarizeBackup(backupWith()).isEmpty).toBe(true)
  })
})
