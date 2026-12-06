import React, { useRef, useState } from 'react'
import { api } from '../api.js'
import { TABLES } from '../local/schema.js'
import { validateBackup } from '../local/restoreValidation.js'
import { summarizeBackup } from './backupSummary.js'

export default function Data() {
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(null)
  const [confirmingRestore, setConfirmingRestore] = useState(false)
  const [error, setError] = useState('')
  const [lastBackup, setLastBackup] = useState(() => {
    try { return localStorage.getItem('expense-tracker-last-backup') || '' } catch { return '' }
  })
  const fileRef = useRef(null)

  const backup = async () => {
    setBusy(true)
    try {
      const data = await api.get('/api/backup')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `expense-backup-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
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
      setPreview({ payload: validated, filename: file.name, summary: summarizeBackup(validated) })
      setConfirmingRestore(false)
      setError('')
    } catch (cause) {
      setPreview(null)
      setConfirmingRestore(false)
      setError(`Backup could not be previewed: ${cause.message}`)
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const applyRestore = async () => {
    if (!preview) return
    setBusy(true)
    setError('')
    try {
      const body = preview.summary.isEmpty
        ? { ...preview.payload, confirm_empty: true }
        : preview.payload
      await api.post('/api/restore', body)
      window.dispatchEvent(new Event('refresh'))
      window.location.reload()
    } catch (cause) {
      setError(`Restore failed: ${cause.message}`)
    } finally {
      setBusy(false)
      setPreview(null)
      setConfirmingRestore(false)
    }
  }

  const cancelPreview = () => {
    setPreview(null)
    setConfirmingRestore(false)
  }

  const backupDate = lastBackup
    ? new Date(lastBackup).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : null

  return (
    <>
      <header className="page-heading data-heading">
        <p className="eyebrow">Keep control of your records</p>
        <h1>Backup &amp; restore</h1>
        <p className="data-intro">Save a copy before changing phones or clearing browser data.</p>
      </header>

      <section className="privacy-card data-device-card" aria-label="Where your data is stored">
        <span className="privacy-lock" aria-hidden="true">✓</span>
        <div className="data-device-copy">
          <h2>Stored on this device</h2>
          <p>Your budget stays in this browser and is not synced to an account.</p>
        </div>
        <span className="local-badge">Private</span>
      </section>

      {error && <p className="data-error" role="alert">{error}</p>}

      <section className="card data-backup-card" aria-labelledby="backup-title">
        <div className="data-action-heading">
          <span className="data-action-icon" aria-hidden="true">↓</span>
          <div>
            <p className="eyebrow">Recommended</p>
            <h2 id="backup-title">Download a backup</h2>
          </div>
        </div>
        <p className="muted">One JSON file contains your envelopes, income, expenses, and money moves.</p>
        <p className={`last-backup${backupDate ? '' : ' missing'}`} role="status" aria-live="polite">
          {backupDate ? `Last downloaded on ${backupDate}` : 'No backup downloaded on this device yet.'}
        </p>
        <button type="button" className="data-primary-action" onClick={backup} disabled={busy}>
          {busy ? 'Preparing your backup…' : 'Download backup'}
        </button>
      </section>

      <section className="card data-restore-card" aria-labelledby="restore-title">
        <div className="data-action-heading">
          <span className="data-action-icon secondary" aria-hidden="true">↥</span>
          <div>
            <p className="eyebrow">Move data to this device</p>
            <h2 id="restore-title">Restore a backup</h2>
          </div>
        </div>
        <p className="muted">Choose an Expense Tracker JSON backup. You can review its date and record counts before replacing anything.</p>
        <input
          ref={fileRef}
          hidden
          className="data-file-input"
          type="file"
          accept=".json,application/json"
          aria-label="Choose an Expense Tracker JSON backup"
          onChange={(event) => restore(event.target.files[0])}
        />
        <button type="button" className="data-secondary-action" onClick={() => fileRef.current?.click()} disabled={busy}>
          Choose backup file
        </button>

        {preview && <div className="restore-preview" aria-live="polite">
          <div className="restore-preview-heading">
            <div>
              <p className="eyebrow">Backup selected</p>
              <h3>Review before restoring</h3>
            </div>
            <button type="button" className="text-button" onClick={cancelPreview} disabled={busy}>Remove</button>
          </div>
          <p className="restore-filename">{preview.filename}</p>
          <p className="muted">Backup date · {preview.summary.exportedAt
            ? new Date(preview.summary.exportedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
            : 'Not included'}</p>
          <div className="backup-counts" aria-label="Record counts in selected backup">
            {preview.summary.counts.map(({ table, label, count }) => (
              <div key={table}><strong>{count}</strong><span>{label}</span></div>
            ))}
          </div>
          {preview.summary.isEmpty
            ? <p className="restore-warning" role="alert">This backup is empty. Restoring it will clear all data on this device.</p>
            : <p className="restore-note">Restoring replaces the current data on this device.</p>}

          {!confirmingRestore
            ? <div className="restore-actions">
                <button type="button" className="danger" onClick={() => setConfirmingRestore(true)} disabled={busy}>
                  Review replacement
                </button>
                <button type="button" className="plain" onClick={cancelPreview} disabled={busy}>Cancel</button>
              </div>
            : <div className="restore-confirmation" role="group" aria-labelledby="restore-confirm-title">
                <h4 id="restore-confirm-title">{preview.summary.isEmpty ? 'Clear all saved data?' : 'Replace current data?'}</h4>
                <p>This cannot be undone. Make sure you selected the right backup.</p>
                <div className="restore-actions">
                  <button type="button" className="danger" onClick={applyRestore} disabled={busy}>
                    {busy ? 'Restoring…' : preview.summary.isEmpty ? 'Clear data and restore' : 'Confirm restore'}
                  </button>
                  <button type="button" className="plain" onClick={() => setConfirmingRestore(false)} disabled={busy}>Go back</button>
                </div>
              </div>}
        </div>}
      </section>

      <section className="install-card"><span aria-hidden="true">⌂</span><div><h2>Install this app</h2><p>Add it to your home screen for quicker access and offline use.</p></div></section>
    </>
  )
}
