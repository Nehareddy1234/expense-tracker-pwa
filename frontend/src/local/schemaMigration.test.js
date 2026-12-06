import { describe, expect, it } from 'vitest'
import { ensureVoiceKeywordColumn, ensureCategoryIconColumn, percentToBasisPoints } from './schema.js'

describe('browser SQLite category migration', () => {
  it('adds voice keywords to existing category tables once', () => {
    const calls = []
    let columns = ['id', 'name']
    const db = {
      exec() { return [{ values: columns.map((name) => [0, name]) }] },
      run(sql) { calls.push(sql); columns.push('voice_keywords') },
    }
    ensureVoiceKeywordColumn(db)
    ensureVoiceKeywordColumn(db)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain("DEFAULT '[]'")
  })
})

describe('browser SQLite envelope icon migration', () => {
  it('adds a default icon to existing category tables once', () => {
    const calls = []
    let columns = ['id', 'name']
    const db = {
      exec() { return [{ values: columns.map((name) => [0, name]) }] },
      run(sql) { calls.push(sql); columns.push('icon') },
    }
    ensureCategoryIconColumn(db)
    ensureCategoryIconColumn(db)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain("DEFAULT 'wallet'")
  })
})

describe('percentage basis points', () => {
  it('parses decimal text exactly and rejects numeric floats', () => {
    expect(percentToBasisPoints('33.3')).toBe(3330)
    expect(percentToBasisPoints('100')).toBe(10000)
    expect(() => percentToBasisPoints('33.333')).toThrow(/two decimal/)
    expect(() => percentToBasisPoints(33.3)).toThrow(/decimal text/)
  })
})
