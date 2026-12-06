"""Pure integer-paise budget-rebalancing optimizer. No DB or FastAPI.

When an expense exceeds its category's envelope balance, we must cover the
deficit by moving money out of other envelopes. Each donor category i can
give at most  balance_i * flexibility_i  and causes  pain_i  per paisa moved
(locked categories can never give). We minimize total pain:

    minimize    sum(x_i * pain_i)
    subject to  sum(x_i) >= deficit
                0 <= x_i <= balance_i * flexibility_i // 100
                x_i = 0 for locked categories
"""

from dataclasses import dataclass

@dataclass(frozen=True)
class Donor:
    id: int
    balance_paise: int
    flexibility_pct: int
    pain: int
    locked: bool = False

    @property
    def capacity_paise(self) -> int:
        if self.locked or self.balance_paise <= 0:
            return 0
        return self.balance_paise * self.flexibility_pct // 100


@dataclass(frozen=True)
class RebalancePlan:
    moves: tuple[tuple[int, int], ...]  # (donor_id, paise_to_move)
    total_pain: int                     # sum(x_i * pain_i), paise-weighted
    pain_score: str                     # fixed-point score from integer hundredths
    feasible: bool


def plan_rebalance(deficit_paise: int, donors: list[Donor]) -> RebalancePlan:
    if type(deficit_paise) is not int:
        raise ValueError("deficit_paise must be integer paise")
    for donor in donors:
        if (type(donor.id) is not int or type(donor.balance_paise) is not int or
                type(donor.flexibility_pct) is not int or type(donor.pain) is not int):
            raise ValueError("donor money and settings must be integers")
        if not 0 <= donor.flexibility_pct <= 100 or not 1 <= donor.pain <= 10:
            raise ValueError("donor flexibility or pain is outside valid bounds")
    if deficit_paise <= 0:
        return RebalancePlan((), 0, "0.00", True)
    caps = [d.capacity_paise for d in donors]
    if sum(caps) < deficit_paise:
        return RebalancePlan((), 0, "0.00", False)

    # For a linear objective, choosing the lowest pain per paise first is the
    # exact LP solution; integer capacities keep every move conserved.
    order = sorted(range(len(donors)), key=lambda i: (donors[i].pain, -caps[i], donors[i].id))
    allocations = [0] * len(donors)
    need = deficit_paise
    for i in order:
        take = min(caps[i], need)
        allocations[i] = take
        need -= take
        if need == 0:
            break

    total = sum(allocations)
    if total != deficit_paise:
        return RebalancePlan((), 0, "0.00", False)
    total_pain = sum(amt * donor.pain for amt, donor in zip(allocations, donors))
    score_hundredths = (total_pain * 100 + total // 2) // total
    moves = tuple(sorted(
        ((donor.id, amt) for donor, amt in zip(donors, allocations) if amt > 0),
        key=lambda move: move[0],
    ))
    return RebalancePlan(moves, total_pain, f"{score_hundredths // 100}.{score_hundredths % 100:02d}", True)


@dataclass(frozen=True)
class BudgetMove:
    from_category_id: int | None  # None = funded from Unallocated
    to_category_id: int
    amount_paise: int


def plan_budget_set(
    targets: dict[int, int], balances: dict[int, dict], unallocated_paise: int
) -> tuple[list[BudgetMove], int]:
    """Turn user-set envelope targets into money moves.

    Envelopes above their target are explicit instructions, so their surplus
    donates first (lowest pain first); idle Unallocated money only tops up
    whatever is still missing. Returns (moves, short_paise) where short > 0
    means the targets cannot all be met.
    """
    needs: list[list[int]] = []
    donors: list[list[int]] = []
    for cid, target in targets.items():
        bal = balances[cid]["balance_paise"]
        if target > bal:
            needs.append([cid, target - bal])
        elif bal > target:
            donors.append([cid, bal - target])
    donors.sort(key=lambda d: (balances[d[0]]["pain_weight"], -d[1]))

    moves: list[BudgetMove] = []
    pool = unallocated_paise
    short = 0
    for cid, need in sorted(needs):
        for donor in donors:
            if need <= 0:
                break
            give = min(donor[1], need)
            if give:
                moves.append(BudgetMove(donor[0], cid, give))
                donor[1] -= give
                need -= give
        take = min(pool, need)
        if take:
            moves.append(BudgetMove(None, cid, take))
            pool -= take
            need -= take
        short += need
    return moves, short
