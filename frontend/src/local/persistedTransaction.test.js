import { test } from 'vitest'
import assert from 'node:assert/strict'
import { persistedTransaction } from './persistedTransaction.js'

function fakeDb() {
  return { calls: [], run(sql) { this.calls.push(sql) } }
}

test('commits only after the browser save succeeds', () => {
  const db = fakeDb()
  const events = []
  const result = persistedTransaction(db, () => { events.push('mutate'); return 42 },
    () => events.push('save'), () => events.push('restore'))
  assert.equal(result, 42)
  assert.deepEqual(events, ['mutate', 'save'])
  assert.deepEqual(db.calls, ['BEGIN', 'COMMIT'])
})

test('rolls back memory and restores prior storage when save fails', () => {
  const db = fakeDb()
  const events = []
  assert.throws(() => persistedTransaction(db, () => events.push('mutate'),
    () => { events.push('save'); throw new Error('quota exceeded') },
    () => events.push('restore')), /change was rolled back.*quota exceeded/)
  assert.deepEqual(events, ['mutate', 'save', 'restore'])
  assert.deepEqual(db.calls, ['BEGIN', 'ROLLBACK'])
})

test('restores storage and rolls back if commit fails', () => {
  const db = fakeDb()
  db.run = function (sql) { this.calls.push(sql); if (sql === 'COMMIT') throw new Error('commit failed') }
  assert.throws(() => persistedTransaction(db, () => null, () => {}, () => {}), /commit failed/)
  assert.deepEqual(db.calls, ['BEGIN', 'COMMIT', 'ROLLBACK'])
})
