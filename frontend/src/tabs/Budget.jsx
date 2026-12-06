import React, { useEffect, useState } from 'react'
import { api, fmt, paiseToText, toPaise } from '../api.js'

function SetBudgets({ rows, plan, setPlan, apply, busy, close }) {
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Set your budgets</h3>
        <p className="muted">
          Type the amount you want in each envelope. Envelopes you leave above
          their target lend the difference (lowest pain first); idle Unallocated
          money tops up whatever is still missing.
        </p>
        {rows.map((c) => (
          <div className="splitrow" key={c.id}>
            <b className="grow">{c.name}{c.type === 'locked' ? ' 🔒' : ''}</b>
            <span className="muted shrink">now {fmt(c.balance_paise)}</span>
            <input
              inputMode="decimal"
              value={c.amount}
              onChange={(e) => setPlan({ ...c, amount: e.target.value }, rows)}
            />
          </div>
        ))}
        {plan && plan.moves.length > 0 && (
          <p className="muted">
            {plan.moves.map((m, i) => (
              <span key={i}>
                {i > 0 && ' · '}
                {m.from_name} → {m.to_name} {fmt(m.amount_paise)}
              </span>
            ))}
          </p>
        )}
        {plan && !plan.feasible && (
          <p className="err-text">Short by {fmt(plan.short_paise)} — add income or lower a target.</p>
        )}
        {plan && plan.feasible && plan.moves.length === 0 && (
          <p className="muted">No moves needed — targets already match the money you have.</p>
        )}
        <div className="row">
          <button
            onClick={apply}
            disabled={busy || !plan || !plan.feasible || plan.moves.length === 0}
          >
            {busy ? 'Moving…' : 'Set budgets'}
          </button>
          <button className="plain" onClick={close} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

function dateLabel(dateText) {
  if (!dateText) return ''
  return new Date(`${dateText}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

function MicIcon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
}

export default function Budget({ active, budget, onGo, onVoice, run }) {
  const [transfers, setTransfers] = useState([])
  const [modal, setModal] = useState(null) // {rows, plan}
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.get('/api/transfers').then(setTransfers).catch(() => {})
  }, [budget])

  if (!budget) return <div className="card muted">Loading…</div>
  if (!active.length)
    return (
      <div className="card">
        <p>No envelopes yet.</p>
        <button onClick={onGo}>Create categories</button>
      </div>
    )

  const rows = budget.categories.filter((c) => !c.archived)
  const cycle = budget.cycle

  const openModal = () =>
    setModal({
      rows: rows.map((c) => ({ ...c, amount: paiseToText(c.balance_paise) })),
      plan: null,
    })

  const targetsOf = (list) =>
    list
      .map((c) => ({ c, p: toPaise(c.amount) }))
      .filter((x) => Number.isFinite(x.p) && x.p >= 0)
      .map((x) => ({ category_id: x.c.id, amount_paise: x.p }))

  const recompute = (updated, list) => {
    const next = list.map((c) => (c.id === updated.id ? updated : c))
    const targets = targetsOf(next)
    setModal({ rows: next, plan: null })
    if (targets.length) api.post('/api/budget/plan', { targets }).then((plan) => setModal((m) => (m ? { ...m, plan } : m))).catch(() => {})
  }

  const apply = async () => {
    const targets = targetsOf(modal.rows)
    if (!targets.length) return
    setBusy(true)
    try {
      await run(() => api.post('/api/budget/apply', { targets }), 'Budgets set — envelopes adjusted.')
      setModal(null)
    } catch {} finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="page-heading budget-heading">
        <p className="eyebrow">{cycle ? `${dateLabel(cycle.start)} – ${dateLabel(cycle.end)}` : 'Your money, at a glance'}</p>
        <div className="page-heading-row"><h1>Budget</h1><span className="cycle-label">This cycle</span></div>
      </header>

      <section className="budget-hero" aria-labelledby="left-to-spend-title">
        <div className="budget-hero-top"><div>
          <p className="eyebrow">Left to spend</p>
          <h2 id="left-to-spend-title">{fmt(cycle?.available_paise ?? 0)}</h2>
        </div>{cycle && <span className="days-left">{cycle.days_remaining} days left</span>}</div>
        <p className="budget-cycle-detail">{cycle ? `${fmt(cycle.spent_paise)} spent of ${fmt(cycle.income_paise)}` : 'Add income to start your first cycle'}</p>
        {cycle && <>
          <div className="budget-progress" role="img" aria-label={`${fmt(cycle.spent_paise)} spent this cycle`}>
            <span style={{ width: `${cycle.income_paise > 0 ? Math.min(100, (cycle.spent_paise / cycle.income_paise) * 100) : 0}%` }} />
          </div>
          <div className="safe-daily"><span>Safe to spend per day</span><strong>{fmt(cycle.safe_to_spend_per_day_paise)}</strong></div>
        </>}
      </section>

      <button type="button" className="voice-row" onClick={onVoice}>
        <span className="voice-row-icon"><MicIcon /></span>
        <span className="voice-row-copy"><strong>Voice quick add</strong><small>Say an expense, then review it</small></span>
        <span aria-hidden="true" className="voice-chevron">›</span>
      </button>

      <section className="envelope-preview" aria-labelledby="budget-envelopes-title">
        <div className="section-heading"><h2 id="budget-envelopes-title">Envelopes</h2><button type="button" className="text-button" onClick={onGo}>See all</button></div>
        <div className="budget-envelope-list">
          {rows.slice(0, 4).map((c, index) => {
            const spentPercent = c.allocated_paise > 0 ? Math.max(0, Math.min(100, (c.spent_paise / c.allocated_paise) * 100)) : 0
            const low = c.balance_paise >= 0 && c.allocated_paise > 0 && c.balance_paise <= c.allocated_paise * 0.15
            return <article className="budget-envelope" key={c.id}>
              <span className={`envelope-monogram tone-${index % 4}`} aria-hidden="true">{c.name.slice(0, 1).toUpperCase()}</span>
              <span className="budget-envelope-info"><span className="budget-envelope-name">{c.name}{c.type === 'locked' && <span className="sr-only">, fixed</span>}</span>
                {(low || c.balance_paise < 0) && <span className="budget-envelope-status">{c.balance_paise < 0 ? 'Over budget' : 'Running low'}</span>}
                <span className="budget-progress small" aria-hidden="true"><span className={c.balance_paise < 0 ? 'over' : ''} style={{ width: `${c.balance_paise < 0 ? 100 : spentPercent}%` }} /></span>
              </span>
              <strong className={c.balance_paise < 0 ? 'warning-text' : ''}>{fmt(c.balance_paise)} <small>left</small></strong>
            </article>
          })}
        </div>
      </section>

      <div className="budget-actions"><button type="button" className="secondary-button" onClick={openModal}>Set budgets</button></div>

      {transfers.length > 0 && (
        <div className="card">
          <h2>Recent money moves</h2>
          {transfers.slice(0, 8).map((t) => (
            <div className="listrow" key={t.id}>
              <div className="l">
                <b>{t.from_name} → {t.to_name}</b>
                <span className="muted">{new Date(t.created_at).toLocaleString()}</span>
              </div>
              <div className="amt">{fmt(t.amount_paise)}</div>
            </div>
          ))}
        </div>
      )}

      {modal && (
        <SetBudgets
          rows={modal.rows}
          plan={modal.plan}
          setPlan={recompute}
          apply={apply}
          busy={busy}
          close={() => setModal(null)}
        />
      )}
    </>
  )
}
