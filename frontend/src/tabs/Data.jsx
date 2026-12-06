import React, { useRef, useState } from 'react'
import { api } from '../api.js'
import { TABLES } from '../local/schema.js'
import { validateBackup } from '../local/restoreValidation.js'

export default function Data() {
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [lastBackup, setLastBackup] = useState(() => { try { return localStorage.getItem('expense-tracker-last-backup') || '' } catch { return '' } })
  const fileRef = useRef(null)

  const backup = async () => {
    setBusy(true)
    try {
      const data = await api.get('/api/backup')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `expense-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(a.href)
      const stamp = new Date().toISOString()
      try { localStorage.setItem('expense-tracker-last-backup', stamp) } catch {}
      setLastBackup(stamp)
      setError('')
    } catch (cause) {
      setError(`Backup failed: ${cause.message}`)
    } finally {
      setBusy(false)
    }
  }

  const restore = async (file) => {
    if (!file) return
    try {
      const payload = JSON.parse(await file.text())
      const validated = validateBackup(payload, { allowEmpty: true })
      setPreview({ payload: validated, filename: file.name })
      setError('')
    } catch (e) {
      setPreview(null)
      setError(`Backup could not be previewed: ${e.message}`)
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const confirmRestore = async () => {
    if (!preview) return
    const { payload } = preview
    const counts = TABLES.map((table) => `${table}: ${payload.tables[table].length}`).join('\n')
    const empty = TABLES.every((table) => payload.tables[table].length === 0)
    const date = payload.exported_at || 'unknown date'
    const warning = empty
      ? `This backup is empty and will clear all saved data. Explicitly confirm this restore?\n\nExported: ${date}`
      : `Restore replaces all current data. Continue with this backup?\n\nExported: ${date}\n${counts}`
    if (!window.confirm(warning)) return
    setBusy(true)
    setError('')
    try {
      await api.post('/api/restore', empty ? { ...payload, confirm_empty: true } : payload)
      window.dispatchEvent(new Event('refresh'))
      window.location.reload()
    } catch (e) {
      setError(`Restore failed: ${e.message}`)
    } finally {
      setBusy(false)
      setPreview(null)
    }
  }

  return (
    <>
      <header className="page-heading"><p className="eyebrow">Private by design</p><h1>Data &amp; privacy</h1></header>
      <section className="privacy-card">
        <span className="privacy-lock" aria-hidden="true">▣</span>
        <h2>Your data stays on this device</h2>
        <p>Expenses and budgets are saved in this browser. Nothing syncs to a server. Keep a backup before changing phones or clearing browser data.</p>
        <span className="local-badge">● Stored locally</span>
      </section>
      <section className="card data-backup-card">
        <div className="section-heading"><h2>Back up your data</h2></div>
        <p className="muted">Download a JSON file and keep it somewhere safe.</p>
        {lastBackup && <p className="last-backup">Last backup · {new Date(lastBackup).toLocaleString('en-IN')}</p>}
        <button className="data-primary-action" onClick={backup} disabled={busy}>{busy ? 'Preparing backup…' : '↓  Download backup'}</button>
      </section>
      <section className="card data-restore-card">
        <h2>Restore from a backup</h2>
        <p className="muted">Preview the backup contents first. Restoring replaces the data currently on this device.</p>
        <button className="ghost data-secondary-action" onClick={() => fileRef.current?.click()} disabled={busy}>Choose backup file</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden
               onChange={(e) => restore(e.target.files[0])} />
        {error && <p className="err-text" role="alert">{error}</p>}
        {preview && <div className="restore-preview" aria-live="polite">
          <h3>Review this backup</h3>
          <p>{preview.filename}</p>
          <p className="muted">Created {preview.payload.exported_at || 'date unknown'}</p>
          <div className="backup-counts">{TABLES.map((table) => <div key={table}><strong>{preview.payload.tables[table].length}</strong><span>{table === 'categories' ? 'Envelopes' : table.replaceAll('_', ' ')}</span></div>)}</div>
          {TABLES.every((table) => preview.payload.tables[table].length === 0) &&
            <p className="err-text">Empty backup. Confirming restore will clear all saved data.</p>}
          <button onClick={confirmRestore} disabled={busy}>{busy ? 'Restoring…' : 'Replace data from backup'}</button>
          <button className="plain" onClick={() => setPreview(null)} disabled={busy}>Cancel</button>
        </div>}
      </section>
      <section className="install-card"><span aria-hidden="true">⌂</span><div><h2>Install this app</h2><p>Add it to your home screen for a full-screen app feel and quicker access.</p></div></section>
    </>
  )
}
