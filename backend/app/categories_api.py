"""Category management: CRUD + archive (never delete, history is preserved)."""

import sqlite3
import json
from collections.abc import Callable
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from . import db
from .schemas import ArchiveCategoryIn, CategoryBalanceSetIn, CategoryIn, CategoryOut, CategoryPatch, FundedCategoryIn

SEED = [
    ("Food", "flexible", 60, 3),
    ("Travel", "flexible", 40, 2),
    ("Shopping", "flexible", 80, 1),
    ("Savings", "locked", 0, 10),
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def seed_categories(conn: sqlite3.Connection) -> None:
    """Seed defaults only when no categories exist at all (first run)."""
    count = conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0]
    if count:
        return
    conn.executemany(
        "INSERT INTO categories (name, type, flexibility, pain_weight, created_at)"
        " VALUES (?, ?, ?, ?, ?)",
        [(n, t, f, p, now_iso()) for n, t, f, p in SEED],
    )
    conn.commit()


def _row_to_out(row: sqlite3.Row) -> CategoryOut:
    values = dict(row, archived=bool(row["archived"]))
    values["voice_keywords"] = json.loads(values.get("voice_keywords") or "[]")
    return CategoryOut(**values)


def _get_or_404(conn: sqlite3.Connection, category_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM categories WHERE id = ?", (category_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Category not found")
    return row


def _check_name_free(
    conn: sqlite3.Connection, name: str, exclude_id: int | None = None
) -> None:
    sql = "SELECT id FROM categories WHERE archived = 0 AND name = ? COLLATE NOCASE"
    args: list = [name.strip()]
    if exclude_id is not None:
        sql += " AND id != ?"
        args.append(exclude_id)
    if conn.execute(sql, args).fetchone():
        raise HTTPException(409, f"An active category named '{name.strip()}' already exists")


def create_router(get_conn: Callable) -> APIRouter:
    router = APIRouter(prefix="/api/categories", tags=["categories"])

    @router.get("", response_model=list[CategoryOut])
    def list_categories(include_archived: bool = False, conn=Depends(get_conn)):
        sql = "SELECT * FROM categories"
        if not include_archived:
            sql += " WHERE archived = 0"
        sql += " ORDER BY archived, id"
        return [_row_to_out(r) for r in conn.execute(sql)]

    @router.post("", response_model=CategoryOut, status_code=201)
    def create_category(body: CategoryIn, conn=Depends(get_conn)):
        _check_name_free(conn, body.name)
        cur = conn.execute(
            "INSERT INTO categories (name, type, flexibility, pain_weight, voice_keywords, icon, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (body.name.strip(), body.type, body.flexibility, body.pain_weight,
             json.dumps(body.voice_keywords, ensure_ascii=False), body.icon, now_iso()),
        )
        return _row_to_out(_get_or_404(conn, cur.lastrowid))

    @router.post("/funded", response_model=CategoryOut, status_code=201)
    def create_funded_category(body: FundedCategoryIn, conn=Depends(get_conn)):
        _check_name_free(conn, body.name)
        balances = db.category_balances(conn)
        for move in body.funding:
            donor = conn.execute("SELECT id, type, archived FROM categories WHERE id = ?", (move.category_id,)).fetchone()
            if donor is None or donor["archived"]:
                raise HTTPException(422, f"Source envelope {move.category_id} is unavailable")
            if donor["type"] == "locked":
                raise HTTPException(422, f"Locked envelope {move.category_id} cannot fund a new envelope")
            balance = balances.get(move.category_id)
            if balance is None or balance["balance_paise"] < move.amount_paise:
                available = balance["balance_paise"] if balance else 0
                raise HTTPException(422, f"Envelope {move.category_id} has only {available} paise available")
        cur = conn.execute(
            "INSERT INTO categories (name, type, flexibility, pain_weight, voice_keywords, icon, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (body.name.strip(), body.type, body.flexibility, body.pain_weight,
             json.dumps(body.voice_keywords, ensure_ascii=False), body.icon, now_iso()),
        )
        new_id = cur.lastrowid
        for move in body.funding:
            conn.execute(
                "INSERT INTO transfers (expense_id, from_category_id, to_category_id, amount_paise, created_at)"
                " VALUES (NULL, ?, ?, ?, ?)",
                (move.category_id, new_id, move.amount_paise, now_iso()),
            )
        return _row_to_out(_get_or_404(conn, new_id))

    @router.put("/{category_id}", response_model=CategoryOut)
    def update_category(category_id: int, body: CategoryPatch, conn=Depends(get_conn)):
        row = _get_or_404(conn, category_id)
        updates = body.model_dump(exclude_unset=True, exclude_none=True)
        if "voice_keywords" in updates:
            updates["voice_keywords"] = json.dumps(updates["voice_keywords"], ensure_ascii=False)
        if "name" in updates:
            updates["name"] = updates["name"].strip()
            _check_name_free(conn, updates["name"], exclude_id=category_id)
        if updates:
            sets = ", ".join(f"{k} = ?" for k in updates)
            conn.execute(
                f"UPDATE categories SET {sets} WHERE id = ?", [*updates.values(), category_id]
            )
        return _row_to_out(_get_or_404(conn, category_id))

    @router.post("/{category_id}/balance", response_model=CategoryOut)
    def set_category_balance(category_id: int, body: CategoryBalanceSetIn, conn=Depends(get_conn)):
        category = _get_or_404(conn, category_id)
        if category["archived"]:
            raise HTTPException(422, "Archived envelopes cannot be rebalanced")
        current = db.category_balances(conn).get(category_id, {}).get("balance_paise", 0)
        difference = body.target_balance_paise - current
        if difference == 0:
            if body.moves:
                raise HTTPException(422, "No money needs to move for this target")
            return _row_to_out(category)
        if difference < 0 and category["type"] == "locked":
            raise HTTPException(422, "Locked envelopes cannot fund a balance reduction")
        if sum(move.amount_paise for move in body.moves) != abs(difference):
            raise HTTPException(422, "Moves must equal the balance difference exactly")
        balances = db.category_balances(conn)
        for move in body.moves:
            if move.category_id == category_id:
                raise HTTPException(422, "An envelope cannot fund itself")
            counterpart = conn.execute("SELECT id, archived, type FROM categories WHERE id = ?", (move.category_id,)).fetchone()
            if counterpart is None or counterpart["archived"]:
                raise HTTPException(422, f"Envelope {move.category_id} is unavailable")
            if difference > 0:
                if counterpart["type"] == "locked":
                    raise HTTPException(422, f"Locked envelope {move.category_id} cannot fund a balance increase")
                available = balances.get(move.category_id, {}).get("balance_paise", 0)
                if available < move.amount_paise:
                    raise HTTPException(422, f"Envelope {move.category_id} has only {available} paise available")
        stamp = now_iso()
        for move in body.moves:
            source, destination = (move.category_id, category_id) if difference > 0 else (category_id, move.category_id)
            conn.execute(
                "INSERT INTO transfers (expense_id, from_category_id, to_category_id, amount_paise, created_at) VALUES (NULL, ?, ?, ?, ?)",
                (source, destination, move.amount_paise, stamp),
            )
        return _row_to_out(_get_or_404(conn, category_id))

    def set_archived(category_id: int, archived: bool, conn, to_category_id: int | None = None) -> CategoryOut:
        row = _get_or_404(conn, category_id)
        if archived:
            balance = db.category_balances(conn).get(category_id, {}).get("balance_paise", 0)
            if balance > 0:
                if to_category_id is None:
                    raise HTTPException(422, "Choose an active envelope for the remaining balance before archiving")
                destination = _get_or_404(conn, to_category_id)
                if destination["archived"] or destination["id"] == category_id:
                    raise HTTPException(422, "Choose a different active envelope")
                conn.execute(
                    "INSERT INTO transfers (expense_id, from_category_id, to_category_id, amount_paise, created_at) VALUES (NULL, ?, ?, ?, ?)",
                    (category_id, to_category_id, balance, now_iso()),
                )
            conn.execute("UPDATE categories SET archived = 1 WHERE id = ?", (category_id,))
        else:
            row = _get_or_404(conn, category_id)
            _check_name_free(conn, row["name"], exclude_id=category_id)
            conn.execute("UPDATE categories SET archived = 0 WHERE id = ?", (category_id,))
        return _row_to_out(_get_or_404(conn, category_id))

    @router.post("/{category_id}/archive", response_model=CategoryOut)
    def archive_category(category_id: int, body: ArchiveCategoryIn | None = None, conn=Depends(get_conn)):
        return set_archived(category_id, True, conn, body.to_category_id if body else None)

    @router.post("/{category_id}/unarchive", response_model=CategoryOut)
    def unarchive_category(category_id: int, conn=Depends(get_conn)):
        return set_archived(category_id, False, conn)

    return router
