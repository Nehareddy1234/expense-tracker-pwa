import React, { useMemo, useState } from 'react'
import { api, fmt, paiseToText, toPaise } from '../api.js'

const ICONS = [
  ['wallet', '👛'], ['home', '⌂'], ['food', '🍲'], ['car', '🚗'], ['heart', '♡'], ['star', '☆'],
  ['shopping', '🛍'], ['plane', '✈'], ['coffee', '☕'], ['school', '▤'], ['pets', '♧'], ['savings', '◉'],
]
const FLEX = {
  fixed: { type: 'locked', flexibility: 0, pain_weight: 10, label: 'Fixed' },
  low: { type: 'flexible', flexibility: 25, pain_weight: 8, label: 'Low' },
  medium: { type: 'flexible', flexibility: 50, pain_weight: 5, label: 'Medium' },
  high: { type: 'flexible', flexibility: 80, pain_weight: 2, label: 'High' },
}
const flexSettings = (level) => {
  const { label, ...settings } = FLEX[level]
  return settings
}

function Icon({ name }) { return <span aria-hidden="true">{ICONS.find(([id]) => id === name)?.[1] || '👛'}</span> }

function EnvelopeRow({ category, balance, active, balances, run, onArchive }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(category.name)
  const [icon, setIcon] = useState(category.icon || 'wallet')
  const [flexibility, setFlexibility] = useState('')
  const [keywords, setKeywords] = useState((category.voice_keywords || []).join(', '))
  const [editingBalance, setEditingBalance] = useState(false)
  const [target, setTarget] = useState(paiseToText(balance?.balance_paise ?? 0))
  const [moves, setMoves] = useState([{ category_id: '', amount: '' }])
  const [balanceError, setBalanceError] = useState('')
  const save = () => run(() => api.put(`/api/categories/${category.id}`, {
    name: name.trim(), icon,
    voice_keywords: keywords.split(',').map((word) => word.trim()).filter(Boolean),
    ...(flexibility ? flexSettings(flexibility) : {}),
  }), 'Envelope updated')
    .then(() => setEditing(false)).catch(() => {})
  const targetPaise = toPaise(target)
  const difference = Number.isSafeInteger(targetPaise) ? targetPaise - (balance?.balance_paise ?? 0) : NaN
  const otherActive = active.filter((item) => item.id !== category.id && (difference > 0 ? item.type !== 'locked' : true))
  const moveAmounts = moves.map((move) => toPaise(move.amount))
  const moveTotal = moveAmounts.reduce((sum, amount) => Number.isSafeInteger(amount) && amount > 0 ? sum + BigInt(amount) : sum, 0n)
  const applyBalance = async () => {
    if (!Number.isSafeInteger(targetPaise) || targetPaise < 0 || moveTotal !== BigInt(Math.abs(difference)) || moves.some((move, index) => !move.category_id || !Number.isSafeInteger(moveAmounts[index]) || moveAmounts[index] <= 0) || new Set(moves.map((move) => move.category_id)).size !== moves.length) {
      setBalanceError('Use valid amounts and split the exact difference across unique envelopes.'); return
    }
    setBalanceError('')
    try {
      await run(() => api.post(`/api/categories/${category.id}/balance`, { target_balance_paise: targetPaise,
        moves: moves.map((move, index) => ({ category_id: Number(move.category_id), amount_paise: moveAmounts[index] })) }), 'Envelope balance updated.')
      setEditingBalance(false)
    } catch (cause) { setBalanceError(cause.message) }
  }
  return <article className="envelope-manage-row">
    <span className="envelope-manage-icon"><Icon name={category.icon} /></span>
    <div className="envelope-manage-copy"><strong>{category.name}</strong>
      <span>{fmt(balance?.balance_paise ?? 0)} left · {category.type === 'locked' ? 'Fixed' : `${category.flexibility}% flexible`}</span>
    </div>
    <button type="button" className="mini ghost" aria-label={`Edit ${category.name}`} onClick={() => setEditing((value) => !value)}>Edit</button>
    <button type="button" className="mini danger" aria-label={`Archive ${category.name}`} onClick={() => onArchive(category)}>Archive</button>
    {editing && <div className="envelope-edit-panel">
      <label className="f" htmlFor={`edit-name-${category.id}`}>Envelope name</label>
      <input id={`edit-name-${category.id}`} value={name} onChange={(event) => setName(event.target.value)} />
      <label className="f" htmlFor={`edit-flex-${category.id}`}>Flexibility</label>
      <select id={`edit-flex-${category.id}`} value={flexibility} onChange={(event) => setFlexibility(event.target.value)}>
        <option value="">Keep current</option>{Object.entries(FLEX).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
      </select>
      <label className="f" htmlFor={`edit-keywords-${category.id}`}>Voice keywords</label>
      <input id={`edit-keywords-${category.id}`} value={keywords} placeholder="e.g. chai, coffee" onChange={(event) => setKeywords(event.target.value)} />
      <div className="icon-picker" aria-label="Choose an icon">{ICONS.map(([id]) =>
        <button key={id} type="button" className={`icon-choice${icon === id ? ' selected' : ''}`} aria-label={id} aria-pressed={icon === id} onClick={() => setIcon(id)}><Icon name={id} /></button>)}</div>
      <div className="row"><button type="button" onClick={save}>Save changes</button><button type="button" className="plain" onClick={() => setEditing(false)}>Cancel</button></div>
    </div>}
    <button type="button" className="balance-edit-link" onClick={() => { setTarget(paiseToText(balance?.balance_paise ?? 0)); setMoves([{ category_id: '', amount: '' }]); setEditingBalance((value) => !value) }}>Edit balance</button>
    {editingBalance && <div className="envelope-edit-panel">
      <label className="f" htmlFor={`target-balance-${category.id}`}>Available balance target (₹)</label>
      <input id={`target-balance-${category.id}`} inputMode="decimal" value={target} onChange={(event) => setTarget(event.target.value)} />
      {moves.map((move, index) => <div className="funding-row" key={index}>
        <label className="sr-only" htmlFor={`balance-counterparty-${category.id}-${index}`}>{difference >= 0 ? 'Source envelope' : 'Move remaining money to'}</label>
        <select id={`balance-counterparty-${category.id}-${index}`} value={move.category_id} onChange={(event) => setMoves(moves.map((item, at) => at === index ? { ...item, category_id: event.target.value } : item))}>
          <option value="">{difference >= 0 ? 'Choose source…' : 'Choose destination…'}</option>{otherActive.map((item) => <option key={item.id} value={item.id}>{item.name} · {fmt(balances.find((row) => row.id === item.id)?.balance_paise ?? 0)}</option>)}
        </select>
        <label className="sr-only" htmlFor={`balance-move-${category.id}-${index}`}>Transfer amount in rupees</label>
        <input id={`balance-move-${category.id}-${index}`} inputMode="decimal" placeholder="₹ amount" value={move.amount} onChange={(event) => setMoves(moves.map((item, at) => at === index ? { ...item, amount: event.target.value } : item))} />
        {moves.length > 1 && <button type="button" className="remove-funding" aria-label="Remove transfer line" onClick={() => setMoves(moves.filter((_, at) => at !== index))}>×</button>}
      </div>)}
      <button type="button" className="text-button add-funding" onClick={() => setMoves([...moves, { category_id: '', amount: '' }])}>+ Add another envelope</button>
      <p className="funding-note">Move {fmt(Math.abs(Number.isSafeInteger(difference) ? difference : 0))} total</p>
      {balanceError && <p className="field-error" role="alert">{balanceError}</p>}
      <div className="row"><button type="button" onClick={applyBalance}>Save balance</button><button type="button" className="plain" onClick={() => setEditingBalance(false)}>Cancel</button></div>
    </div>}
  </article>
}

export default function Categories({ cats, budget, run }) {
  const [form, setForm] = useState({ name: '', icon: 'wallet', amount: '', flexibility: 'medium', keywords: '' })
  const [funding, setFunding] = useState([{ category_id: '', amount: '' }])
  const [error, setError] = useState('')
  const [archiveCategory, setArchiveCategory] = useState(null)
  const [archiveDestination, setArchiveDestination] = useState('')
  const [archiveError, setArchiveError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = cats.filter((category) => !category.archived)
  const archived = cats.filter((category) => category.archived)
  const donors = active.filter((category) => category.type !== 'locked')
  const activeBalances = budget?.categories ?? []
  const budgetPaise = toPaise(form.amount)
  const fundingPaise = useMemo(() => funding.map((row) => toPaise(row.amount)), [funding])
  const totalFundingBig = fundingPaise.reduce((sum, value) => Number.isSafeInteger(value) && value > 0 ? sum + BigInt(value) : sum, 0n)
  const totalFunding = totalFundingBig <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(totalFundingBig) : null
  const ready = form.name.trim().length > 0 && Number.isSafeInteger(budgetPaise) && budgetPaise > 0 &&
    funding.every((row, index) => row.category_id && Number.isSafeInteger(fundingPaise[index]) && fundingPaise[index] > 0) &&
    new Set(funding.map((row) => row.category_id)).size === funding.length && totalFundingBig === BigInt(Number.isSafeInteger(budgetPaise) && budgetPaise > 0 ? budgetPaise : 0) &&
    funding.every((row, index) => (activeBalances.find((item) => String(item.id) === row.category_id)?.balance_paise ?? 0) >= fundingPaise[index])

  const setFundingRow = (index, patch) => setFunding(funding.map((row, at) => at === index ? { ...row, ...patch } : row))
  const add = async (event) => {
    event.preventDefault()
    if (!ready) { setError('Choose a name, budget, and available funding that adds up exactly.'); return }
    const preset = flexSettings(form.flexibility)
    setBusy(true); setError('')
    try {
      await run(() => api.post('/api/categories/funded', {
        name: form.name.trim(), icon: form.icon, ...preset,
        voice_keywords: form.keywords.split(',').map((word) => word.trim()).filter(Boolean),
        budget_paise: budgetPaise,
        funding: funding.map((row, index) => ({ category_id: Number(row.category_id), amount_paise: fundingPaise[index] })),
      }), `${form.name.trim()} envelope created`)
      setForm({ name: '', icon: 'wallet', amount: '', flexibility: 'medium', keywords: '' })
      setFunding([{ category_id: '', amount: '' }])
    } catch (cause) { setError(cause.message) } finally { setBusy(false) }
  }
  const finishArchive = async () => {
    const balance = activeBalances.find((item) => item.id === archiveCategory.id)?.balance_paise ?? 0
    if (balance > 0 && !archiveDestination) { setArchiveError('Choose where to move the remaining balance.'); return }
    setArchiveError('')
    try {
      await run(() => api.post(`/api/categories/${archiveCategory.id}/archive`, balance > 0 ? { to_category_id: Number(archiveDestination) } : {}), `Archived ${archiveCategory.name}`)
      setArchiveCategory(null)
    } catch (cause) { setArchiveError(cause.message) }
  }

  return <>
    <header className="page-heading"><p className="eyebrow">Give every rupee a purpose</p><h1>Envelopes</h1></header>
    <section className="envelope-total"><span>Currently assigned</span><strong>{fmt(activeBalances.reduce((sum, category) => sum + category.balance_paise, 0))}</strong></section>

    <section className="card envelope-create-card" aria-labelledby="create-envelope-title">
      <div className="section-heading"><h2 id="create-envelope-title">New envelope</h2></div>
      <form onSubmit={add}>
        <label className="f" htmlFor="envelope-name">Name</label>
        <input id="envelope-name" maxLength="60" value={form.name} placeholder="e.g. Weekend trips" onChange={(event) => setForm({ ...form, name: event.target.value })} />
        <span className="f icon-label">Choose an icon</span>
        <div className="icon-picker">{ICONS.map(([id]) => <button key={id} type="button" className={`icon-choice${form.icon === id ? ' selected' : ''}`} aria-label={id} aria-pressed={form.icon === id} onClick={() => setForm({ ...form, icon: id })}><Icon name={id} /></button>)}</div>
        <label className="f" htmlFor="envelope-budget">Starting budget (₹)</label>
        <input id="envelope-budget" inputMode="decimal" placeholder="0.00" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
        <label className="f" htmlFor="envelope-flexibility">How flexible is this money?</label>
        <select id="envelope-flexibility" value={form.flexibility} onChange={(event) => setForm({ ...form, flexibility: event.target.value })}>
          {Object.entries(FLEX).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
        </select>
        <div className="funding-heading"><strong>Fund it from</strong><span>{totalFunding === null ? 'Amount too large' : fmt(totalFunding)} / {Number.isSafeInteger(budgetPaise) && budgetPaise > 0 ? fmt(budgetPaise) : fmt(0)}</span></div>
        {funding.map((row, index) => <div className="funding-row" key={index}>
          <label className="sr-only" htmlFor={`fund-source-${index}`}>Source envelope</label>
          <select id={`fund-source-${index}`} value={row.category_id} onChange={(event) => setFundingRow(index, { category_id: event.target.value })}>
            <option value="">Choose source…</option>{donors.map((donor) => <option key={donor.id} value={donor.id}>{donor.name} · {fmt(activeBalances.find((item) => item.id === donor.id)?.balance_paise ?? 0)} available</option>)}
          </select>
          <label className="sr-only" htmlFor={`fund-amount-${index}`}>Amount in rupees from source {index + 1}</label>
          <input id={`fund-amount-${index}`} inputMode="decimal" placeholder="₹ amount" value={row.amount} onChange={(event) => setFundingRow(index, { amount: event.target.value })} />
          {funding.length > 1 && <button type="button" className="remove-funding" aria-label="Remove funding source" onClick={() => setFunding(funding.filter((_, at) => at !== index))}>×</button>}
        </div>)}
        <button type="button" className="text-button add-funding" onClick={() => setFunding([...funding, { category_id: '', amount: '' }])}>+ Add another source</button>
        <label className="f" htmlFor="envelope-keywords">Voice keywords <span className="muted">(optional, comma separated)</span></label>
        <input id="envelope-keywords" value={form.keywords} placeholder="e.g. chai, coffee, snacks" onChange={(event) => setForm({ ...form, keywords: event.target.value })} />
        <p className={`funding-note${totalFundingBig === BigInt(Number.isSafeInteger(budgetPaise) && budgetPaise > 0 ? budgetPaise : 0) && budgetPaise > 0 ? ' balanced' : ''}`}>{totalFundingBig === BigInt(Number.isSafeInteger(budgetPaise) && budgetPaise > 0 ? budgetPaise : 0) && budgetPaise > 0 ? 'Funding adds up exactly.' : 'Funding must match the starting budget exactly.'}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button className="create-envelope-button" disabled={busy}>{busy ? 'Creating…' : 'Create envelope'}</button>
      </form>
    </section>

    <section className="envelope-manage-list" aria-labelledby="active-envelopes-title">
      <div className="section-heading"><h2 id="active-envelopes-title">Your envelopes</h2><span className="muted">{active.length} active</span></div>
      <div className="envelope-manage-shell">{active.map((category) => <EnvelopeRow key={category.id} category={category} balance={activeBalances.find((item) => item.id === category.id)} active={active} balances={activeBalances} run={run} onArchive={(item) => { setArchiveCategory(item); setArchiveDestination(''); setArchiveError('') }} />)}</div>
    </section>
    {archiveCategory && <div className="modal-bg" onClick={() => setArchiveCategory(null)}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="archive-title" onClick={(event) => event.stopPropagation()}>
        <p className="eyebrow">Envelope settings</p><h3 id="archive-title">Archive {archiveCategory.name}?</h3>
        <p className="muted">Its expense history stays in your records. You can restore this envelope later.</p>
        {(activeBalances.find((item) => item.id === archiveCategory.id)?.balance_paise ?? 0) > 0 ? <>
          <p>Move the remaining {fmt(activeBalances.find((item) => item.id === archiveCategory.id).balance_paise)} to:</p>
          <label className="sr-only" htmlFor="archive-destination">Destination envelope</label>
          <select id="archive-destination" value={archiveDestination} onChange={(event) => setArchiveDestination(event.target.value)}><option value="">Choose destination…</option>{active.filter((item) => item.id !== archiveCategory.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        </> : (activeBalances.find((item) => item.id === archiveCategory.id)?.balance_paise ?? 0) < 0 && <p className="field-error">This envelope is overspent by {fmt(-(activeBalances.find((item) => item.id === archiveCategory.id).balance_paise))}. Its transaction history will remain available.</p>}
        {archiveError && <p className="field-error" role="alert">{archiveError}</p>}
        <div className="row"><button type="button" className="danger" onClick={finishArchive}>Archive envelope</button><button type="button" className="plain" onClick={() => setArchiveCategory(null)}>Keep envelope</button></div>
      </section>
    </div>}
    {archived.length > 0 && <section className="card"><h2>Archived ({archived.length})</h2>{archived.map((category) => <div className="listrow" key={category.id}><b>{category.name}</b><button className="mini ghost" onClick={() => run(() => api.post(`/api/categories/${category.id}/unarchive`), `Restored ${category.name}`)}>Restore</button></div>)}</section>}
  </>
}
