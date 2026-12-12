import React, { useCallback, useEffect, useState } from 'react'
import { api } from './api.js'
import Budget from './tabs/Budget.jsx'
import Expenses from './tabs/Expenses.jsx'
import Income from './tabs/Income.jsx'
import Categories from './tabs/Categories.jsx'
import Data from './tabs/Data.jsx'
import VoiceQuickAdd from './voice/VoiceQuickAdd.jsx'
import { readQuickIntent } from './voice/quickRoute.js'

const NAV_ITEMS = [
  { id: 'budget', label: 'Budget', path: <path d="M12 3v9h9a9 9 0 1 1-9-9z" /> },
  { id: 'categories', label: 'Envelopes', path: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="m3 8 9 6 9-6" /></> },
  { id: 'income', label: 'Income', path: <><path d="M12 4v14" /><path d="m6 12 6 6 6-6" /></> },
  { id: 'data', label: 'Backup', path: <><path d="M12 3v11m-4-4 4 4 4-4M5 18v3h14v-3" /></> },
]

export default function App() {
  const [tab, setTab] = useState('budget')
  const [cats, setCats] = useState([])
  const [budget, setBudget] = useState(null)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null)
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [quickIntent] = useState(() => readQuickIntent(window.location, window.history))
  const [quickDismissed, setQuickDismissed] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)

  const reload = useCallback(async () => {
    const [c, b] = await Promise.all([
      api.get('/api/categories?include_archived=true'),
      api.get('/api/budget'),
    ])
    setCats(c)
    setBudget(b)
  }, [])

  useEffect(() => {
    reload().catch((e) => setError(e.message))
    const h = () => reload().catch(() => {})
    window.addEventListener('refresh', h)
    return () => window.removeEventListener('refresh', h)
  }, [reload])

  useEffect(() => {
    const onUpdate = () => setUpdateAvailable(true)
    window.addEventListener('expense-tracker:update-available', onUpdate)
    return () => window.removeEventListener('expense-tracker:update-available', onUpdate)
  }, [])

  useEffect(() => {
    if (!error && !toast) return
    const t = setTimeout(() => { setError(null); setToast(null) }, 4200)
    return () => clearTimeout(t)
  }, [error, toast])

  // run(action, toastMsg): perform a mutation, then refresh shared state.
  const run = useCallback(
    async (action, msg) => {
      setError(null)
      try {
        const r = await action()
        await reload()
        if (msg) setToast(msg)
        return r
      } catch (e) {
        setError(e.message)
        throw e
      }
    },
    [reload]
  )

  const active = cats.filter((c) => !c.archived)
  const shared = { cats, active, budget, run }

  return (
    <div className="app">
      {updateAvailable && <div className="banner update" role="status" aria-live="polite">
        <span>A new version is ready.</span>
        <button onClick={() => window.dispatchEvent(new Event('expense-tracker:apply-update'))}>Update now</button>
      </div>}
      {error && <div className="banner err" role="alert">{error}</div>}
      {!error && toast && <div className="banner" role="status">{toast}</div>}

      {(voiceOpen || (quickIntent && !quickDismissed)) ? <VoiceQuickAdd active={active} run={run}
        initialText={voiceOpen ? null : quickIntent.text}
        onClose={() => { setVoiceOpen(false); setQuickDismissed(true) }} /> : <>
        <main className="screen">
          {tab === 'budget' && <Budget {...shared} onGo={() => setTab('categories')} onVoice={() => setVoiceOpen(true)} />}
          {tab === 'expenses' && <Expenses {...shared} onVoice={() => setVoiceOpen(true)} onCreateEnvelope={() => setTab('categories')} />}
          {tab === 'income' && <Income {...shared} />}
          {tab === 'categories' && <Categories {...shared} />}
          {tab === 'data' && <Data />}
        </main>
        <nav className="tabs" aria-label="Main">
          {NAV_ITEMS.slice(0, 2).map(({ id, label, path }) => (
            <button key={id} type="button" className={`nav-item${tab === id ? ' on' : ''}`} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
              <svg className="ico" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>
              <span>{label}</span>
            </button>
          ))}
          <div className="nav-add-wrap">
            <button type="button" className={`nav-add${tab === 'expenses' ? ' on' : ''}`} aria-label="Add expense" aria-current={tab === 'expenses' ? 'page' : undefined} onClick={() => setTab('expenses')}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
            <span className={`nav-add-label${tab === 'expenses' ? ' on' : ''}`} aria-hidden="true">Spend</span>
          </div>
          {NAV_ITEMS.slice(2).map(({ id, label, path }) => (
            <button key={id} type="button" className={`nav-item${tab === id ? ' on' : ''}`} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
              <svg className="ico" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </>}
    </div>
  )
}
