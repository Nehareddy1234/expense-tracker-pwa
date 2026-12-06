const EN = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fourty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  ek: 1, eka: 1, ik: 1, aik: 1, एक: 1, एकं: 1,
  do: 2, dho: 2, दो: 2, द्वि: 2, teen: 3, tin: 3, तीन: 3,
  char: 4, chaar: 4, चार: 4, paanch: 5, panch: 5, पाँच: 5, पांच: 5,
  cheh: 6, chhe: 6, छह: 6, saat: 7, sat: 7, सात: 7, aath: 8, आठ: 8,
  nau: 9, नौ: 9, dus: 10, das: 10, दस: 10, gyarah: 11, ग्यारह: 11,
  barah: 12, बारह: 12, pandrah: 15, पंद्रह: 15, bees: 20, bis: 20, बीस: 20,
  tees: 30, तीस: 30, chaalis: 40, चालीस: 40, pachaas: 50, pachhas: 50, पचास: 50,
  saath: 60, साठ: 60, sattar: 70, सत्तर: 70, assi: 80, अस्सी: 80,
  nabbe: 90, नब्बे: 90, sau: 100, hundred: 100, सौ: 100,
  hazaar: 1000, hajar: 1000, thousand: 1000, हजार: 1000, हज़ार: 1000,
  lakh: 100000, lac: 100000, लाख: 100000,
}

const norm = (s) => String(s ?? '').normalize('NFC').toLocaleLowerCase('en-IN').replace(/[‐‑‒–—-]/g, ' ').replace(/\s+/g, ' ').trim()
const dateFrom = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

function wordValue(tokens) {
  if (!tokens.length || tokens.some((t) => !(t in EN))) return null
  let total = 0
  let current = 0
  for (const token of tokens) {
    const value = EN[token]
    if (value === 100) current = (current || 1) * 100
    else if (value === 1000 || value === 100000) {
      total += (current || 1) * value
      current = 0
    } else if (current > 0 && current < 10 && value >= 20) current = current * 100 + value
    else current += value
  }
  return total + current
}

function amountsIn(text) {
  const found = []
  const numeric = /(?:₹|\brs\.?\s*|\brupees?\s*)?\d[\d,]*(?:\.\d+)?\s*(?:lakh|lakhs|lac|lacs|k)?/giu
  for (const m of text.matchAll(numeric)) {
    const raw = m[0].trim()
    const digits = raw.match(/\d[\d,]*(?:\.\d+)?/)
    if (!digits) continue
    const num = digits[0]
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(num)) continue
    const [rupees, paise = ''] = num.replaceAll(',', '').split('.')
    let amount = BigInt(rupees) * 100n + BigInt(paise.padEnd(2, '0'))
    const suffix = raw.toLowerCase().match(/(k|lakh|lakhs|lac|lacs)\s*$/)?.[1]
    if (suffix === 'k') amount *= 1000n
    else if (suffix) amount *= 100000n
    if (amount > 0n && amount <= BigInt(Number.MAX_SAFE_INTEGER)) found.push({ amountPaise: Number(amount), start: m.index, end: m.index + m[0].length })
  }

  const words = [...text.matchAll(/[\p{L}\p{M}]+/gu)]
  for (let i = 0; i < words.length;) {
    if (!(norm(words[i][0]) in EN)) { i++; continue }
    const startAt = i
    const values = []
    while (i < words.length && norm(words[i][0]) in EN) values.push(norm(words[i++][0]))
    const parsed = wordValue(values)
    if (parsed !== null && parsed > 0 && Number.isSafeInteger(parsed * 100)) {
      const start = words[startAt].index
      const end = words[i - 1].index + words[i - 1][0].length
      if (!found.some((m) => start < m.end && end > m.start)) found.push({ amountPaise: parsed * 100, start, end })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}

function dateMatch(text, now) {
  const today = new Date(now)
  const base = Number.isNaN(today.valueOf()) ? new Date() : today
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate())
  const dateWords = [
    ['day before yesterday', 2], ['day-before-yesterday', 2], ['parson', 2], ['parso', 2], ['परसों', 2],
    ['yesterday', 1], ['kal', 1], ['कल', 1], ['today', 0], ['aaj', 0], ['आज', 0],
  ]
  for (const [phrase, days] of dateWords) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').exec(text)
    if (match) {
      d.setDate(d.getDate() - days)
      return { date: dateFrom(d), start: match.index + match[1].length, end: match.index + match[0].length }
    }
  }
  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
  const hindiDays = { somvar: 1, mangalvar: 2, budhvar: 3, guruwar: 4, shukravar: 5, shanivar: 6, ravivar: 0 }
  const tokens = [...text.matchAll(/[\p{L}\p{M}]+/gu)]
  for (const token of tokens) {
    const name = norm(token[0])
    const weekday = weekdays.indexOf(name) >= 0 ? weekdays.indexOf(name) : hindiDays[name]
    if (weekday !== undefined && weekday >= 0) {
      const back = (d.getDay() - weekday + 7) % 7
      d.setDate(d.getDate() - back)
      return { date: dateFrom(d), start: token.index, end: token.index + token[0].length }
    }
  }
  return { date: dateFrom(d), start: -1, end: -1 }
}

function categoryMatches(text, categories) {
  const matches = []
  for (const category of categories) {
    const keywords = category.voice_keywords ?? category.keywords
    const terms = [category.name, ...(Array.isArray(keywords) ? keywords : [])]
    for (const term of terms) {
      if (!term?.trim()) continue
      const escaped = norm(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
      const match = new RegExp(`(^|[^\p{L}\p{N}])(${escaped})(?=$|[^\p{L}\p{N}])`, 'iu').exec(text)
      if (match) matches.push({ categoryId: category.id, start: match.index + match[1].length, end: match.index + match[0].length, length: match[2].length })
    }
  }
  if (!matches.length) return null
  const longest = Math.max(...matches.map((m) => m.length))
  const best = matches.filter((m) => m.length === longest)
  const unique = new Map(best.map((m) => [m.categoryId, m]))
  return unique.size === 1 ? [...unique.values()][0] : { ambiguous: true, start: best[0].start, end: best[0].end }
}

export function parseSpokenExpense(text, categories, now = new Date()) {
  const source = String(text ?? '')
  const normalized = norm(source)
  const baseDate = dateMatch('', now).date
  if (!normalized) return { amountPaise: null, categoryId: null, date: baseDate, note: '', confidence: 0 }
  const amountCandidates = amountsIn(normalized)
  const amount = amountCandidates[0] ?? null
  const date = dateMatch(normalized, now)
  const category = categoryMatches(normalized, categories ?? [])
  const ranges = []
  if (amount) ranges.push([amount.start, amount.end])
  if (date.start >= 0) ranges.push([date.start, date.end])
  let note = normalized
  for (const [start, end] of ranges.sort((a, b) => b[0] - a[0])) note = `${note.slice(0, start)} ${note.slice(end)}`
  note = note.replace(/(?:\brs\.?\b|\brupees?\b|\bfor\b|\bspent\b|\bspend\b|\bpaid\b|\bbuy\b|\bbought\b|\bon\b|\bat\b|₹)/giu, ' ').replace(/[\d,]+(?:\.\d+)?/g, ' ').replace(/[.,!?]+/g, ' ').replace(/\s+/g, ' ').trim()
  let confidence = 0
  if (amount) confidence += 0.55
  if (category && !category.ambiguous) confidence += 0.25
  if (category?.ambiguous) confidence -= 0.2
  if (date.start >= 0) confidence += 0.1
  if (amountCandidates.length > 1) confidence -= 0.1
  return {
    amountPaise: amount?.amountPaise ?? null,
    categoryId: category && !category.ambiguous ? category.categoryId : null,
    date: date.date,
    note,
    confidence: Math.max(0, Math.min(1, Math.round(confidence * 100) / 100)),
  }
}
