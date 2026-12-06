// Ported from backend/app/optimizer.py. This LP
// (minimise sum(x_i * pain_i) s.t. sum(x_i) >= deficit, 0 <= x_i <= cap_i)
// is solved exactly by filling donors in ascending pain order — no solver needed.

export function capacityPaise(d) {
  if (d.locked || d.balance_paise <= 0) return 0
  return Number((BigInt(d.balance_paise) * BigInt(d.flexibility_pct)) / 100n)
}

export function planRebalance(deficitPaise, donors) {
  if (!Number.isSafeInteger(deficitPaise)) throw new RangeError('deficit must be safe integer paise')
  for (const d of donors) {
    if (!Number.isSafeInteger(d.balance_paise) || !Number.isSafeInteger(d.flexibility_pct) ||
        !Number.isSafeInteger(d.pain) || !Number.isSafeInteger(d.id)) {
      throw new RangeError('donor fields must be safe integers')
    }
  }
  if (deficitPaise <= 0) {
    return { moves: [], total_pain: 0, pain_score: '0.00', feasible: true }
  }
  const caps = donors.map(capacityPaise)
  const totalCap = caps.reduce((a, b) => a + b, 0)
  if (totalCap < deficitPaise) {
    return { moves: [], total_pain: 0, pain_score: '0.00', feasible: false }
  }
  const x = caps.map(() => 0)
  let need = deficitPaise
  const order = donors
    .map((d, i) => i)
    .sort((a, b) => donors[a].pain - donors[b].pain || caps[b] - caps[a] || donors[a].id - donors[b].id)
  for (const i of order) {
    if (need <= 0) break
    const take = Math.min(caps[i], need)
    x[i] = take
    need -= take
  }
  const total = x.reduce((a, b) => a + b, 0)
  if (!Number.isSafeInteger(total)) throw new RangeError('total reallocation exceeds safe integer paise')
  const totalPainBig = donors.reduce((acc, d, i) => acc + BigInt(x[i]) * BigInt(d.pain), 0n)
  if (totalPainBig > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('weighted pain total exceeds safe integer range')
  const totalPain = Number(totalPainBig)
  const denominator = BigInt(total)
  const painScoreHundredths = Number((totalPainBig * 200n + denominator) / (2n * denominator))
  const moves = donors
    .map((d, i) => [d.id, x[i]])
    .filter(([, amt]) => amt > 0)
    .sort((a, b) => a[0] - b[0])
  const scoreBig = BigInt(painScoreHundredths)
  return {
    moves,
    total_pain: totalPain,
    pain_score: `${scoreBig / 100n}.${String(scoreBig % 100n).padStart(2, '0')}`,
    feasible: true,
  }
}

// Mirror of backend/app/optimizer.py plan_budget_set: turn user-set envelope
// targets into moves. Surplus above an explicit target donates first (lowest
// pain first); Unallocated money only tops up the rest. { moves, short }.
export function planBudgetSet(targets, balances, unallocatedPaise) {
  const needs = []
  const donors = []
  for (const [cidStr, target] of Object.entries(targets)) {
    const cid = Number(cidStr)
    const bal = balances[cid] ? balances[cid].balance_paise : 0
    if (target > bal) needs.push([cid, target - bal])
    else if (bal > target) donors.push([cid, bal - target])
  }
  donors.sort((a, b) => balances[a[0]].pain_weight - balances[b[0]].pain_weight || b[1] - a[1])

  const moves = []
  let pool = unallocatedPaise
  let short = 0
  for (const [cid, need0] of needs.sort((a, b) => a[0] - b[0])) {
    let need = need0
    for (const donor of donors) {
      if (need <= 0) break
      const give = Math.min(donor[1], need)
      if (give) {
        moves.push({ from: donor[0], to: cid, amount: give })
        donor[1] -= give
        need -= give
      }
    }
    const take = Math.min(pool, need)
    if (take) {
      moves.push({ from: null, to: cid, amount: take })
      pool -= take
      need -= take
    }
    short += need
  }
  return { moves, short }
}
