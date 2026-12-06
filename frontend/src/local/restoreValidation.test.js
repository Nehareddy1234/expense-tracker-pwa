import { expect, test } from 'vitest'
import assert from 'node:assert/strict'
import { validateBackup } from './restoreValidation.js'

const empty = () => ({ app: 'expense-tracker', schema_version: 1, tables: {
  categories: [], income: [], income_allocations: [], split_templates: [],
  split_template_items: [], expenses: [], transfers: [],
} })
const sample = () => {
  const backup = empty()
  backup.tables.categories.push({ id: 1, name: 'Food', type: 'flexible', flexibility: 60, pain_weight: 3, archived: 0, created_at: '2026-01-01T00:00:00Z' })
  backup.tables.income.push({ id: 1, amount_paise: 12050, note: null, income_date: '2026-01-01', created_at: '2026-01-01T00:00:00Z' })
  backup.tables.income_allocations.push({ id: 1, income_id: 1, category_id: 1, amount_paise: 12050 })
  return backup
}

test('validates a complete backup with integer paise and conserved income', () => {
  assert.equal(validateBackup(sample()).tables.income_allocations[0].amount_paise, 12050)
})
test('migrates version-one category rows with an empty keyword list', () => {
  const backup = sample()
  backup.schema_version = 1
  delete backup.tables.categories[0].voice_keywords
  const migrated = validateBackup(backup)
  expect(migrated.schema_version).toBe(4)
  expect(migrated.tables.categories[0].voice_keywords).toBe('[]')
  expect(migrated.tables.categories[0].icon).toBe('wallet')
})
test('migrates version-two template percentages to integer basis points', () => {
  const backup = sample()
  backup.schema_version = 2
  backup.tables.categories[0].voice_keywords = '[]'
  backup.tables.split_templates.push({ id: 1, name: 'Monthly', created_at: '2026-01-01T00:00:00Z' })
  backup.tables.split_template_items.push({ id: 1, template_id: 1, category_id: 1, percent: 33.3 })
  const migrated = validateBackup(backup)
  expect(migrated.schema_version).toBe(4)
  expect(migrated.tables.split_template_items[0].percent_bp).toBe(3330)
  expect(migrated.tables.categories[0].icon).toBe('wallet')
  expect(migrated.tables.split_template_items[0]).not.toHaveProperty('percent')
})
test('migrates version-three envelope rows with the default icon', () => {
  const backup = sample()
  backup.schema_version = 3
  backup.tables.categories[0].voice_keywords = '[]'
  const migrated = validateBackup(backup)
  expect(migrated.schema_version).toBe(4)
  expect(migrated.tables.categories[0].icon).toBe('wallet')
})
test('rejects empty backups without explicit confirmation', () => {
  assert.throws(() => validateBackup(empty()), /explicitly confirm/)
  assert.doesNotThrow(() => validateBackup(empty(), { allowEmpty: true }))
})
test('rejects decimal paise before restore can mutate tables', () => {
  const backup = sample()
  backup.tables.income_allocations[0].amount_paise = 12049.5
  assert.throws(() => validateBackup(backup), /integer paise/)
})
test('rejects allocation totals that do not equal income', () => {
  const backup = sample()
  backup.tables.income_allocations[0].amount_paise = 12049
  assert.throws(() => validateBackup(backup), /sum exactly/)
})
test('rejects missing fields and broken references', () => {
  const missing = sample()
  delete missing.tables.categories[0].pain_weight
  assert.throws(() => validateBackup(missing), /contain exactly/)
  const brokenRef = sample()
  brokenRef.tables.income_allocations[0].category_id = 9
  assert.throws(() => validateBackup(brokenRef), /Invalid categories reference/)
})
