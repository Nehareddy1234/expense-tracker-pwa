function localDateText(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function monthDate(year, monthIndex, day) {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, monthIndex, Math.min(day, lastDay)))
}

export function getBudgetCycleWindow(incomes, now = new Date()) {
  const today = localDateText(now)
  const anchorText = incomes
    .map((income) => income.income_date)
    .filter((date) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today)
    .sort()
    .at(-1)
  if (!anchorText) return null

  const [anchorYear, anchorMonth, anchorDay] = anchorText.split('-').map(Number)
  const todayMonth = now.getFullYear() * 12 + now.getMonth()
  const anchorMonthIndex = anchorYear * 12 + anchorMonth - 1
  let offset = todayMonth - anchorMonthIndex
  let start = monthDate(anchorYear, anchorMonth - 1 + offset, anchorDay)
  if (localDateText(start) > today) {
    offset -= 1
    start = monthDate(anchorYear, anchorMonth - 1 + offset, anchorDay)
  }
  const nextStart = monthDate(anchorYear, anchorMonth - 1 + offset + 1, anchorDay)
  const end = new Date(nextStart.getTime() - 86400000)
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const daysRemaining = Math.floor((end.getTime() - todayUtc) / 86400000) + 1
  return { start: localDateText(start), end: localDateText(end), daysRemaining }
}

export function summarizeBudgetCycle(incomes, expenses, availablePaise, now = new Date()) {
  const cycle = getBudgetCycleWindow(incomes, now)
  if (!cycle) return null
  const incomeTotal = incomes.reduce((sum, row) => {
    if (row.income_date < cycle.start || row.income_date > cycle.end) return sum
    if (!Number.isSafeInteger(row.amount_paise) || row.amount_paise < 0) throw new Error('Income must be integer paise')
    return sum + BigInt(row.amount_paise)
  }, 0n)
  const spentTotal = expenses.reduce((sum, row) => {
    if (row.expense_date < cycle.start || row.expense_date > cycle.end) return sum
    if (!Number.isSafeInteger(row.amount_paise) || row.amount_paise < 0) throw new Error('Expense must be integer paise')
    return sum + BigInt(row.amount_paise)
  }, 0n)
  if (!Number.isSafeInteger(availablePaise)) throw new Error('Available money must be integer paise')
  const safeDaily = cycle.daysRemaining > 0 && availablePaise > 0
    ? Number(BigInt(availablePaise) / BigInt(cycle.daysRemaining)) : 0
  return {
    ...cycle,
    income_paise: Number(incomeTotal),
    spent_paise: Number(spentTotal),
    available_paise: availablePaise,
    safe_to_spend_per_day_paise: safeDaily,
  }
}
