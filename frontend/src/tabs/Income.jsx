import React, { useEffect, useState } from 'react'
import { api, fmt, toPaise, today } from '../api.js'
import { percentToBasisPoints } from '../local/schema.js'

const emptyRow = () => ({ category_id: '', value: '' })

export default function Income({ active, budget, run }) {
  const [history, setHistory] = useState([])
  const [templates, setTemplates] = useState([])
  const [form, setForm] = useState({ amount: '', date: today(), note: '' })
  const [mode, setMode] = useState('percent')
  const [rows, setRows] = useState([emptyRow(), emptyRow()])
  const [tplName, setTplName] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () =>
    Promise.all([api.get('/api/income'), api.get('/api/split-templates')]).then(([h, t]) => {
      setHistory(h)
      setTemplates(t)
    })
  useEffect(() => {
    load().catch(() => {})
  }, [])

  const setRow = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const total = toPaise(form.amount) || 0
  const usedPaiseBig = rows.reduce((sum, r) => {
    if (!r.value) return sum
    if (mode === 'amount') {
      const amount = toPaise(r.value)
      return Number.isSafeInteger(amount) && amount >= 0 ? sum + BigInt(amount) : sum
    }
    try { return sum + (BigInt(total) * BigInt(percentToBasisPoints(r.value))) / 10000n } catch { return sum }
  }, 0n)
  const usedSafe = usedPaiseBig <= BigInt(Number.MAX_SAFE_INTEGER)
  const usedPaise = usedSafe ? Number(usedPaiseBig) : Number.MAX_SAFE_INTEGER
  const leftoverBig = BigInt(total) - usedPaiseBig
  const leftover = leftoverBig < BigInt(Number.MIN_SAFE_INTEGER) ? Number.MIN_SAFE_INTEGER : Number(leftoverBig)
  const rowsOk = rows.every((r) => r.category_id && r.value)
  const cycle = budget?.cycle

  const applyTemplate = async (tid) => {
    if (!tid) return
    const t = templates.find((x) => x.id === Number(tid))
    setRows(t.items.map((i) => ({ category_id: i.category_id ?? 'none', value: String(i.percent) })))
    setMode('percent')
  }

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await run(() =>
        api.post('/api/income', {
          amount_paise: total,
          income_date: form.date,
          note: form.note || null,
          splits: rows
            .filter((r) => r.category_id && r.value)
            .map((r) => ({
              category_id: r.category_id === 'none' ? null : Number(r.category_id),
              ...(mode === 'amount' ? { amount_paise: toPaise(r.value) } : { percent: r.value.trim() }),
            })),
        })
      )
      load()
      setForm({ ...form, amount: '', note: '' })
      setRows([emptyRow(), emptyRow()])
    } catch {} finally {
      setBusy(false)
    }
  }

  const saveTemplate = async () => {
    if (!tplName.trim() || mode !== 'percent') return
    try {
      await run(() =>
        api.post('/api/split-templates', {
          name: tplName.trim(),
          items: rows
            .filter((r) => r.category_id && r.value)
            .map((r) => ({
              category_id: r.category_id === 'none' ? null : Number(r.category_id),
              percent: r.value.trim(),
            })),
        })
      )
      setTplName('')
      load()
    } catch {}
  }

  return (
    <>
      <header className="page-heading">
        <p className="eyebrow">Keep your envelopes funded</p>
        <h1>Income</h1>
      </header>
      {cycle && <section className="income-cycle" aria-label="Income this cycle">
        <div><span>Received this cycle</span><strong>{fmt(cycle.income_paise)}</strong></div>
        <div><span>Cycle dates</span><strong>{cycle.start} – {cycle.end}</strong></div>
      </section>}
      <div className="card income-form-card">
        <div className="section-heading"><h2>Add income</h2><span className="cycle-label">Split it once</span></div>
        <div className="row">
          <div style={{ flex: 1 }}>
            <label className="f" htmlFor="income-amount">Amount (₹)</label>
            <input id="income-amount" inputMode="decimal" placeholder="0.00" value={form.amount}
                   onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          </div>
          <div style={{ flex: 1 }}>
            <label className="f" htmlFor="income-date">Date</label>
            <input id="income-date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </div>
        </div>
        <label className="f" htmlFor="income-note">Note</label>
        <input id="income-note" placeholder="e.g. Salary" value={form.note}
               onChange={(e) => setForm({ ...form, note: e.target.value })} />

        {templates.length > 0 && (
          <>
            <label className="f" htmlFor="income-template">Load a saved split</label>
            <select id="income-template" defaultValue="" onChange={(e) => applyTemplate(e.target.value)}>
              <option value="" disabled>Choose template…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.items.map((i) => `${i.category_name} ${i.percent}%`).join(', ')}
                </option>
              ))}
            </select>
          </>
        )}

        <div className="row" style={{ margin: '12px 0 6px' }}>
          <h3 className="split-title">Split across envelopes</h3>
          <div className="shrink">
            <button type="button" className={mode === 'percent' ? '' : 'plain'} onClick={() => setMode('percent')}>%</button>
            {' '}
            <button type="button" className={mode === 'amount' ? '' : 'plain'} onClick={() => setMode('amount')}>₹</button>
          </div>
        </div>
        {rows.map((r, i) => (
          <div className="splitrow" key={i}>
            <label className="sr-only" htmlFor={`income-category-${i}`}>Envelope for split line {i + 1}</label>
            <select id={`income-category-${i}`} value={r.category_id} onChange={(e) => setRow(i, { category_id: e.target.value })}>
              <option value="">Category…</option>
              {active.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.type === 'locked' ? ' 🔒' : ''}</option>
              ))}
              <option value="none">Unallocated</option>
            </select>
            <label className="sr-only" htmlFor={`income-split-${i}`}>{mode === 'percent' ? 'Percent' : 'Amount in rupees'} for split line {i + 1}</label>
            <input id={`income-split-${i}`} inputMode="decimal" placeholder={mode === 'percent' ? '%' : '₹'} value={r.value}
                   onChange={(e) => setRow(i, { value: e.target.value })} />
            <button type="button" className="rm ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>−</button>
          </div>
        ))}
        <button type="button" className="mini ghost" onClick={() => setRows([...rows, emptyRow()])}>
          + add line
        </button>

        {total > 0 && (
          <p className={`muted ${leftover < 0 ? 'bad' : ''}`}>
            {usedSafe ? `Split ${fmt(usedPaise)} of ${fmt(total)} · ` : 'Split total exceeds the safe amount range. '}
            {leftoverBig < 0n
              ? `over by ${fmt(-leftover)} — reduce some lines`
              : usedSafe ? `${fmt(leftover)} will stay Unallocated` : ''}
          </p>
        )}
        <div className="row" style={{ marginTop: 10 }}>
          <button onClick={submit} disabled={busy || !total || !usedSafe || leftoverBig < 0n}>
            {busy ? 'Adding…' : 'Add income'}
          </button>
        </div>
        {mode === 'percent' && rowsOk && (
          <div className="row" style={{ marginTop: 10 }}>
            <input placeholder="Save this split as template…" value={tplName}
                   onChange={(e) => setTplName(e.target.value)} />
            <button type="button" className="mini ghost shrink" onClick={saveTemplate} disabled={!tplName.trim()}>
              Save
            </button>
          </div>
        )}
      </div>

      <section className="income-history" aria-labelledby="income-history-title">
        <div className="section-heading"><h2 id="income-history-title">Recent income</h2><span className="muted">{history.length} entries</span></div>
        {history.length === 0 && <p className="muted">No income logged yet.</p>}
        {history.map((x) => (
          <article className="income-history-row" key={x.id}>
            <span className="income-icon" aria-hidden="true">↗</span>
            <div className="l">
              <b>{x.note || x.income_date}</b>
              <span className="muted income-split-summary">
                {x.splits.map((s) => `${s.category_name} ${fmt(s.amount_paise)}`).join(' · ')}
                {x.unallocated_paise > 0 && ` · Unallocated ${fmt(x.unallocated_paise)}`}
              </span>
            </div>
            <div className="amt good">{fmt(x.amount_paise)}</div>
          </article>
        ))}
      </section>
    </>
  )
}
