import React, { useEffect, useRef, useState } from 'react'
import { api, fmt, today, toPaise } from '../api.js'
import { PlanModal } from '../tabs/Expenses.jsx'
import { decodeAudioTo16k } from './audio.js'
import { parseSpokenExpense } from './parser.js'

function rupeesFromPaise(value) {
  if (!Number.isSafeInteger(value)) return ''
  const whole = Math.floor(value / 100)
  const cents = String(value % 100).padStart(2, '0')
  return `${whole}.${cents}`
}

function useSpeechRecognition(onText, onStatus, onListening) {
  const recognitionRef = useRef(null)
  const start = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) return false
    try {
      const recognition = new Recognition()
      recognition.lang = 'en-IN'
      recognition.continuous = true
      recognition.interimResults = true
      recognition.onresult = (event) => {
        const transcript = [...event.results].map((result) => result[0]?.transcript || '').join(' ').trim()
        if (transcript) onText(transcript)
      }
      recognition.onstart = () => onListening(true)
      recognition.onerror = () => { onListening(false); onStatus('Browser speech recognition stopped. You can type the words below.') }
      recognition.onend = () => { onListening(false); onStatus('Speech recognition ended. Review the text or type corrections.') }
      recognition.start()
      recognitionRef.current = recognition
      onStatus('Listening with browser speech recognition…')
      return true
    } catch { return false }
  }
  const stop = () => { try { recognitionRef.current?.stop() } catch {}; recognitionRef.current = null }
  return { start, stop, isActive: () => Boolean(recognitionRef.current) }
}

export default function VoiceQuickAdd({ active, run, initialText, onClose }) {
  const [rawText, setRawText] = useState(initialText || '')
  const [modelStatus, setModelStatus] = useState('Loading local Whisper…')
  const [listening, setListening] = useState(false)
  const [speechListening, setSpeechListening] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState(null)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [proposal, setProposal] = useState(null)
  const workerRef = useRef(null)
  const readyRef = useRef(false)
  const readyWaitRef = useRef(null)
  const recorderRef = useRef(null)
  const streamRef = useRef(null)
  const chunksRef = useRef([])
  const recognition = useSpeechRecognition(setRawText, setModelStatus, setSpeechListening)
  const recognitionRef = useRef(recognition)
  recognitionRef.current = recognition

  const reviewText = (text) => {
    const spoken = text.trim()
    setRawText(spoken)
    const parsed = parseSpokenExpense(spoken, active, new Date())
    setDraft({
      amount: parsed.amountPaise === null ? '' : rupeesFromPaise(parsed.amountPaise),
      category_id: parsed.categoryId === null ? '' : String(parsed.categoryId),
      date: parsed.date || today(),
      note: parsed.note,
      confidence: parsed.confidence,
    })
    setEditing(false)
  }

  const startFallback = () => {
    recorderRef.current?.stop?.()
    streamRef.current?.getTracks().forEach((track) => track.stop())
    setListening(false)
    if (!recognitionRef.current.start()) setModelStatus('Voice recognition is unavailable here. Type your expense below.')
  }

  const startRecorder = (stream) => {
    streamRef.current = stream
    const options = typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? { mimeType: 'audio/webm;codecs=opus' } : undefined
    const recorder = new MediaRecorder(stream, options)
    recorderRef.current = recorder
    chunksRef.current = []
    recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data) }
    recorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop())
      setListening(false)
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
      if (!blob.size) { setModelStatus('No audio was recorded. Type the expense below.'); return }
      let loaded = readyRef.current
      if (!loaded) loaded = await Promise.race([
        readyWaitRef.current?.ready ?? Promise.resolve(false),
        new Promise((resolve) => setTimeout(() => resolve(false), 12000)),
      ])
      if (loaded && workerRef.current) {
        setModelStatus('Transcribing on this device…')
        try {
          const audio = await decodeAudioTo16k(blob)
          workerRef.current.postMessage({ type: 'transcribe', audio: audio.buffer }, [audio.buffer])
        } catch (e) {
          setError(e.message)
          if (!recognitionRef.current.isActive() && !recognitionRef.current.start()) setModelStatus('Type the words you spoke to continue.')
        }
      } else if (!recognitionRef.current.isActive()) {
        if (!recognitionRef.current.start()) setModelStatus('Whisper did not finish loading. Type the words you spoke to continue.')
        else setModelStatus('Whisper did not finish loading. Listening with browser speech recognition…')
      }
    }
    recorder.start()
    setListening(true)
    setModelStatus(readyRef.current ? 'Listening… tap Stop when finished.' : 'Listening while local Whisper prepares…')
  }

  useEffect(() => {
    let disposed = false
    const worker = new Worker(new URL('./whisper.worker.js', import.meta.url), { type: 'module' })
    workerRef.current = worker
    let resolveReady
    const ready = new Promise((resolve) => { resolveReady = resolve })
    readyWaitRef.current = { ready, resolve: resolveReady }
    worker.onmessage = (event) => {
      if (disposed) return
      if (event.data.type === 'progress') {
        const file = event.data.progress?.file
        setModelStatus(file ? `Preparing local model: ${file}` : 'Preparing local Whisper…')
      } else if (event.data.type === 'ready') {
        readyRef.current = true
        resolveReady(true)
        setModelStatus('Local Whisper is ready.')
      } else if (event.data.type === 'transcript') {
        setListening(false)
        reviewText(event.data.text || '')
      } else if (event.data.type === 'error') {
        readyRef.current = false
        resolveReady(false)
        setError(`Local Whisper is unavailable: ${event.data.message}`)
        if (initialText) setModelStatus('Shortcut text is ready. Review it or edit it below.')
        else startFallback()
      }
    }
    worker.postMessage({ type: 'load' })

    if (initialText) {
      setModelStatus('Text received from shortcut. Review before saving.')
    } else {
      setModelStatus('Requesting microphone…')
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        startFallback()
      } else {
        navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
          if (disposed || recognitionRef.current.isActive()) { stream.getTracks().forEach((track) => track.stop()); return }
          startRecorder(stream)
        }).catch(() => {
          setModelStatus('Microphone access was unavailable. Trying browser speech recognition…')
          if (!recognitionRef.current.start()) setModelStatus('Voice input is unavailable. Type your expense below.')
        })
      }
    }
    return () => {
      disposed = true
      if (recorderRef.current) {
        recorderRef.current.onstop = null
        recorderRef.current.ondataavailable = null
        try { recorderRef.current.stop() } catch {}
      }
      streamRef.current?.getTracks().forEach((track) => track.stop())
      recognitionRef.current.stop()
      worker.terminate()
    }
  }, [])

  useEffect(() => {
    if (initialText && active.length && !draft) reviewText(initialText)
  }, [initialText, active, draft])

  const startListening = async () => {
    setError('')
    setRawText('')
    setDraft(null)
    setEditing(false)
    setSaved(false)
    if (navigator.mediaDevices?.getUserMedia && window.MediaRecorder) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        if (recognitionRef.current.isActive()) { stream.getTracks().forEach((track) => track.stop()); return }
        startRecorder(stream)
        return
      } catch {}
    }
    if (!recognition.start()) setModelStatus('Voice input is unavailable. Type your expense below.')
  }

  const save = async () => {
    const amountPaise = toPaise(draft?.amount)
    if (!draft?.category_id) { setError('Choose the envelope for this expense.'); setEditing(true); return }
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) { setError('Enter an amount greater than ₹0 with at most two decimal places.'); setEditing(true); return }
    if (!draft.date) { setError('Choose the date for this expense.'); setEditing(true); return }
    setError('')
    setBusy(true)
    try {
      const result = await run(() => api.post('/api/expenses', {
        category_id: Number(draft.category_id), amount_paise: amountPaise,
        expense_date: draft.date, description: draft.note.trim() || null,
      }), 'Voice expense saved.')
      setSaved(true)
      if (result.needs_rebalance) setProposal({ proposal: result.proposal, expense: result.expense })
    } catch {} finally { setBusy(false) }
  }

  return <div className="voice-screen">
    <header className="page-heading voice-page-heading"><p className="eyebrow">Private quick entry</p><div className="voice-heading"><h1>Quick add</h1>
      <button className="plain" onClick={onClose}>Close</button></div></header>
    <p className="voice-local-note">Audio and transcript stay on this device.</p>
    <p className="voice-model-status" role="status" aria-live="polite">{modelStatus}</p>
    {(listening || speechListening) && <button className="stop-listening" onClick={() => { setModelStatus('Stopping…'); if (recognitionRef.current.isActive()) recognitionRef.current.stop(); else recorderRef.current?.stop() }}>Stop and review</button>}
    {!listening && !speechListening && !draft && <button className="start-listening" onClick={startListening}>Start listening</button>}
    <label className="f" htmlFor="voice-transcript">Spoken text (editable)</label>
    <textarea id="voice-transcript" rows="3" value={rawText} onChange={(event) => setRawText(event.target.value)} placeholder="Example: two fifty chai yesterday" />
    {!draft && <button className="ghost" onClick={() => reviewText(rawText)} disabled={!rawText.trim()}>Review text</button>}
    {draft && <section className="voice-confirm" aria-labelledby="voice-confirm-title">
      <h3 id="voice-confirm-title">Confirm expense</h3>
      {!editing ? <dl>
        <dt>Amount</dt><dd>{Number.isSafeInteger(toPaise(draft.amount)) ? fmt(toPaise(draft.amount)) : 'Needs a valid amount'}</dd>
        <dt>Envelope</dt><dd>{active.find((category) => String(category.id) === draft.category_id)?.name || 'Choose an envelope'}</dd>
        <dt>Date</dt><dd>{draft.date}</dd><dt>Note</dt><dd>{draft.note || 'None'}</dd>
      </dl> : <div>
        <label className="f" htmlFor="voice-amount">Amount (₹)</label>
        <input id="voice-amount" inputMode="decimal" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
        <label className="f" htmlFor="voice-category">Envelope</label>
        <select id="voice-category" value={draft.category_id} onChange={(e) => setDraft({ ...draft, category_id: e.target.value })}>
          <option value="">Choose…</option>{active.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
        <label className="f" htmlFor="voice-date">Date</label>
        <input id="voice-date" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
        <label className="f" htmlFor="voice-note">Note</label>
        <input id="voice-note" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
      </div>}
      {error && <p role="alert" className="field-error">{error}</p>}
      {saved ? <p role="status" className="good">Saved to your expense log.</p> : <div className="voice-actions">
        <button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save expense'}</button>
        {!editing && <button className="ghost" onClick={() => setEditing(true)}>Edit</button>}
        <button className="plain" onClick={() => { setDraft(null); setEditing(false); setError('') }}>Cancel</button>
        <button className="text-button" onClick={startListening}>Speak again</button>
      </div>}
    </section>}
    {proposal && <PlanModal proposal={proposal.proposal} expense={proposal.expense} active={active} run={run}
      close={() => setProposal(null)} />}
  </div>
}
