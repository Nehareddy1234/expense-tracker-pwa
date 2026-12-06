export function persistedTransaction(db, mutate, persist, restore) {
  db.run('BEGIN')
  let committed = false
  try {
    const result = mutate()
    persist()
    db.run('COMMIT')
    committed = true
    return result
  } catch (error) {
    if (!committed) {
      try { db.run('ROLLBACK') } catch {}
      try { restore() } catch (restoreError) {
        throw new Error(`Could not save this change, and the previous browser save could not be restored: ${restoreError.message}`)
      }
    }
    throw new Error(`Could not save this change to browser storage. The change was rolled back. Free browser storage and try again. (${error.message})`)
  }
}
