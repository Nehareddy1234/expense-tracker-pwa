import React, { useEffect, useRef, useState } from 'react'
import { api, fmt, paiseToText, toPaise, today } from '../api.js'
import { handleDialogKey } from './dialogKeys.js'
import { filterExpenses } from './expenseHistory.js'

export function PlanModal({ proposal, expense, active, run, close }) {
  const deficit = proposal.deficit_paise
  const target = active.find((c) => c.id === expense.category_id)?.name || 'category'
  const [amounts, setAmounts] = useState(
    Object.fromEntries(proposal.moves.map((m) => [m.category_id, paiseToText(m.amount_paise)]))
  )
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef(null)
  const firstActionRef = useRef(null)
  const closeRef = useRef(close)
  const [amountError, setAmountError] = useState('')

  useEffect(() => { closeRef.current = close }, [close])
  useEffect(() => {
    const previous = document.activeElement
    firstActionRef.current?.focus()
    const onKeyDown = (event) => handleDialogKey(event, {
      items: [...(dialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled])') ?? [])],
      activeElement: document.activeElement,
      close: closeRef.current,
    })
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown); previous?.focus?.() }
  }, [])

  if (!proposal.feasible) {
    return (
      <div className="modal-bg" onClick={close}>
        <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="overspend-title" onClick={(e) => e.stopPropagation()}>
          <p className="eyebrow">Budget check</p>
          <h3 id="overspend-title">Not enough spare money</h3>
          <p>
            {expense.description || 'This expense'} put <b>{target}</b> short by{' '}
            <b>{fmt(deficit)}</b>, but no other envelope can cover it — flexible envelopes
            together can free only {fmt(proposal.moves.reduce((a, m) => a + m.max_paise, 0))}
            {proposal.moves.length ? '' : ' (none have spare flexible money)'}.
          </p>
          <p className="muted">
            The expense is already logged, so <b>{target}</b> will simply show as overspent.
            Add income or move money later from the Income tab.
          </p>
          <button ref={firstActionRef} className="plain" onClick={close}>Log it as overspend</button>
        </div>
      </div>
    )
  }

  const chosen = proposal.moves.map((m) => ({
    ...m,
    parsed: toPaise(amounts[m.category_id] ?? 0),
    edit: Number.isSafeInteger(toPaise(amounts[m.category_id] ?? 0))
      ? Math.max(0, Math.min(toPaise(amounts[m.category_id] ?? 0), m.max_paise)) : 0,
  }))
  const covered = chosen.reduce((a, m) => a + m.edit, 0)

  const apply = async () => {
    if (chosen.some((m) => !Number.isSafeInteger(m.parsed) || m.parsed < 0 || m.parsed > m.max_paise)) {
      setAmountError('Enter a non-negative amount with at most two decimals, no greater than the suggested maximum.')
      return
    }
    setAmountError('')
    setBusy(true)
    try {
      await run(
        () =>
          api.post(`/api/expenses/${expense.id}/rebalance`, {
            moves: chosen.filter((m) => m.edit > 0).map((m) => ({ category_id: m.category_id, amount_paise: m.edit })),
          }),
        covered >= deficit ? 'Money moved — envelopes updated.' : `Moved ${fmt(covered)}; ${target} still overspent by ${fmt(deficit - covered)}.`
      )
      close()
    } catch {} finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-bg" onClick={close}>
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="overspend-title" onClick={(e) => e.stopPropagation()}>
        <p className="eyebrow">Budget check</p>
        <h3 id="overspend-title">Cover the {fmt(deficit)} gap?</h3>
        <p className="muted">
          {expense.description || 'This expense'} cost {fmt(expense.amount_paise)} but{' '}
          <b>{target}</b> only had {fmt(expense.amount_paise - deficit)}. Lowest-pain suggestion
          (weighted pain {proposal.pain_score}):
        </p>
        <h4 className="proposal-heading">Suggested from flexible envelopes</h4>
        {chosen.map((m) => (
          <div className="proposal-row" key={m.category_id}>
            <div className="proposal-source"><strong>{m.category_name}</strong><span>{(active.find(c => c.id === m.category_id)?.pain_weight ?? 0) <= 3 ? 'Easy to spare' : 'Some impact'}</span></div>
            <label className="sr-only" htmlFor={`rebalance-source-${m.category_id}`}>Donor envelope</label>
            <select className="sr-only" id={`rebalance-source-${m.category_id}`} disabled value={m.category_id}>
              <option value={m.category_id}>from {m.category_name} (pain {active.find(c => c.id === m.category_id)?.pain_weight})</option>
            </select>
            <input
              id={`rebalance-amount-${m.category_id}`}
              aria-label={`Amount to move from ${m.category_name}`}
              aria-invalid={amountError ? 'true' : 'false'}
              inputMode="decimal"
              value={amounts[m.category_id]}
              onChange={(e) => setAmounts({ ...amounts, [m.category_id]: e.target.value })}
            />
            <span className="muted shrink">of {fmt(m.max_paise)}</span>
          </div>
        ))}
        <p className="muted">
          Moving {fmt(covered)} of {fmt(deficit)} needed
          {covered < deficit && ` — ${target} would still overspend by ${fmt(deficit - covered)}`}
        </p>
        {amountError && <p className="field-error" role="alert">{amountError}</p>}
        <div className="row">
          <button ref={firstActionRef} onClick={apply} disabled={busy || covered === 0}>
            {busy ? 'Moving…' : 'Move the money'}
          </button>
          <button className="plain" onClick={close} disabled={busy}>
            No — go overspent
          </button>
        </div>
      </div>
    </div>
  )
}

function yesterday() {
  const date = new Date(`${today()}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

function MicIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
}

export default function Expenses({ active, budget, run, onVoice, onCreateEnvelope }) {
  const [form, setForm] = useState(() => {
    let category_id = ''
    try { category_id = localStorage.getItem('expense-tracker-last-category') || '' } catch {}
    return { category_id, amount: '', date: today(), description: '' }
  })
  const [proposal, setProposal] = useState(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [chooseDate, setChooseDate] = useState(false)
  const [expenses, setExpenses] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [historyQuery, setHistoryQuery] = useState('')
  const [historyCategory, setHistoryCategory] = useState('')

  useEffect(() => {
    let current = true
    setHistoryLoading(true)
    api.get('/api/expenses?limit=100').then((result) => {
      if (current) { setExpenses(result); setHistoryError('') }
    }).catch((error) => {
      if (current) setHistoryError(`Could not load expenses: ${error.message}`)
    }).finally(() => { if (current) setHistoryLoading(false) })
    return () => { current = false }
  }, [budget])

  const visibleExpenses = filterExpenses(expenses, { categoryId: historyCategory, query: historyQuery })

  const amountPaise = toPaise(form.amount)
  const amountValid = Number.isSafeInteger(amountPaise) && amountPaise > 0
  const selectedCategory = budget?.categories.find((category) => String(category.id) === form.category_id)
  const afterExpense = selectedCategory && amountValid ? selectedCategory.balance_paise - amountPaise : null

  const submit = async (e) => {
    e.preventDefault()
    const amount = amountPaise
    if (!form.category_id) { setFormError('Choose an envelope for this expense.'); return }
    if (!Number.isSafeInteger(amount) || amount <= 0) { setFormError('Enter an amount greater than ₹0 with no more than two decimal places.'); return }
    setFormError('')
    setBusy(true)
    try {
      const res = await run(() =>
        api.post('/api/expenses', {
          category_id: Number(form.category_id),
          amount_paise: amount,
          expense_date: form.date,
          description: form.description || null,
        })
      )
      try { localStorage.setItem('expense-tracker-last-category', form.category_id) } catch {}
      setForm({ ...form, category_id: form.category_id, amount: '', description: '' })
      if (res.needs_rebalance) setProposal({ p: res.proposal, x: res.expense })
    } catch {} finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="page-heading spend-heading"><p className="eyebrow">Quick entry</p><h1>Add expense</h1></header>
      <form className="spend-form" onSubmit={submit}>
        <section className="spend-amount-block">
          <label className="f" htmlFor="expense-amount">Amount</label>
          <div className="amount-entry"><span aria-hidden="true">₹</span>
            <input id="expense-amount" autoFocus required inputMode="decimal" placeholder="0.00" aria-invalid={formError ? 'true' : 'false'} value={form.amount}
              onChange={(e) => { setForm({ ...form, amount: e.target.value }); setFormError('') }} />
            <button type="button" className="amount-mic" aria-label="Add expense by voice" onClick={onVoice}><MicIcon /></button>
          </div>
          {selectedCategory && amountValid && <p className={`balance-feedback${afterExpense < 0 ? ' warning' : ''}`}>
            {selectedCategory.name} has {fmt(selectedCategory.balance_paise)} left{afterExpense < 0
              ? `; this will be ${fmt(-afterExpense)} over budget`
              : `; ${fmt(afterExpense)} after this`}
          </p>}
        </section>

        <section className="spend-field-group" aria-labelledby="spend-category-title">
          <h2 id="spend-category-title">Category</h2>
          <div className="category-chips">
            {active.map((category) => <button key={category.id} type="button" className="category-chip"
              aria-pressed={form.category_id === String(category.id)}
              onClick={() => setForm({ ...form, category_id: String(category.id) })}>{category.name}</button>)}
            <button type="button" className="category-chip new-chip" onClick={onCreateEnvelope}>+ New</button>
          </div>
        </section>

        <section className="spend-field-group" aria-labelledby="spend-date-title">
          <h2 id="spend-date-title">Date</h2>
          <div className="date-chips">
            <button type="button" className="date-chip" aria-pressed={form.date === today()} onClick={() => { setForm({ ...form, date: today() }); setChooseDate(false) }}>Today</button>
            <button type="button" className="date-chip" aria-pressed={form.date === yesterday()} onClick={() => { setForm({ ...form, date: yesterday() }); setChooseDate(false) }}>Yesterday</button>
            <button type="button" className="date-chip" aria-pressed={chooseDate} onClick={() => setChooseDate((value) => !value)}>Pick date</button>
          </div>
          {chooseDate && <label className="f" htmlFor="expense-date">Choose a date</label>}
          {chooseDate && <input id="expense-date" required type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />}
        </section>

        <section className="spend-field-group note-group">
          <label className="f" htmlFor="expense-description">Note <span className="muted">(optional)</span></label>
          <input id="expense-description" placeholder="What was it for?" value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </section>
        {formError && <p className="field-error" role="alert">{formError}</p>}
        <button className="save-expense" disabled={busy}>
          {busy ? 'Saving…' : amountValid ? `Save expense · ${fmt(amountPaise)}` : 'Save expense'}
        </button>
      </form>

      <section className="expense-history" aria-labelledby="expense-history-title">
        <div className="section-heading">
          <h2 id="expense-history-title">Recent expenses</h2>
          <span className="muted">{expenses.length === 100 ? 'Latest 100' : `${expenses.length} entries`}</span>
        </div>
        <div className="expense-history-tools">
          <label className="sr-only" htmlFor="expense-history-search">Search expenses</label>
          <input id="expense-history-search" type="search" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} placeholder="Search note or date" />
          <label className="sr-only" htmlFor="expense-history-category">Filter by envelope</label>
          <select id="expense-history-category" value={historyCategory} onChange={(event) => setHistoryCategory(event.target.value)}>
            <option value="">All envelopes</option>
            {active.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </div>
        {historyLoading && <p className="muted" role="status">Loading expenses…</p>}
        {historyError && <p className="field-error" role="alert">{historyError}</p>}
        {!historyLoading && !historyError && expenses.length === 0 && <p className="muted">No expenses yet. Your saved expenses will appear here.</p>}
        {!historyLoading && !historyError && expenses.length > 0 && visibleExpenses.length === 0 && <p className="muted">No expenses match those filters.</p>}
        {!historyLoading && !historyError && visibleExpenses.map((expense) => (
          <article className="expense-history-row" key={expense.id}>
            <span className="income-icon" aria-hidden="true">−</span>
            <div className="expense-history-copy">
              <strong>{expense.description || expense.category_name}</strong>
              <span>{expense.category_name} · {new Date(`${expense.expense_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </div>
            <strong className="expense-history-amount">−{fmt(expense.amount_paise)}</strong>
          </article>
        ))}
      </section>

      {proposal && (
        <PlanModal
          proposal={proposal.p}
          expense={proposal.x}
          active={active}
          run={run}
          close={() => setProposal(null)}
        />
      )}
    </>
  )
}
