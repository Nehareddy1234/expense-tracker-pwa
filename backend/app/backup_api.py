"""Whole-database JSON export/import: the app's entire state is these tables."""

import json
import sqlite3
from collections.abc import Callable
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

TABLES = [
    "categories",
    "income",
    "income_allocations",
    "split_templates",
    "split_template_items",
    "expenses",
    "transfers",
]

# Delete children before parents (FK-safe). The implicit transaction started
# by the first DELETE is committed (or rolled back on error) by get_conn.
DELETE_ORDER = list(reversed(TABLES))
SCHEMA_VERSION = 4
FIELDS = {
    "categories": {"id", "name", "type", "flexibility", "pain_weight", "voice_keywords", "icon", "archived", "created_at"},
    "income": {"id", "amount_paise", "note", "income_date", "created_at"},
    "income_allocations": {"id", "income_id", "category_id", "amount_paise"},
    "split_templates": {"id", "name", "created_at"},
    "split_template_items": {"id", "template_id", "category_id", "percent_bp"},
    "expenses": {"id", "category_id", "amount_paise", "description", "expense_date", "created_at"},
    "transfers": {"id", "expense_id", "from_category_id", "to_category_id", "amount_paise", "created_at"},
}


def _validate_current(payload: dict, allow_empty: bool = False) -> dict:
    """Validate the complete snapshot before restore starts deleting rows."""
    if not isinstance(payload, dict) or payload.get("app") != "expense-tracker":
        raise ValueError("Not an expense-tracker backup file")
    if payload.get("schema_version") != SCHEMA_VERSION:
        raise ValueError(f"Unsupported schema_version {payload.get('schema_version')}")
    if payload.get("exported_at") is not None and not isinstance(payload.get("exported_at"), str):
        raise ValueError("exported_at must be text")
    tables = payload.get("tables")
    if not isinstance(tables, dict) or any(not isinstance(tables.get(t), list) for t in TABLES):
        raise ValueError(f"Backup must contain table arrays: {TABLES}")
    if not allow_empty and all(not tables[t] for t in TABLES):
        raise ValueError("This backup is empty; explicitly confirm restoring an empty backup")

    indexed = {table: {} for table in TABLES}
    for table in TABLES:
        for index, row in enumerate(tables[table]):
            if not isinstance(row, dict) or set(row) != FIELDS[table]:
                raise ValueError(f"{table}[{index}] must contain exactly: {sorted(FIELDS[table])}")
            row_id = row["id"]
            if type(row_id) is not int or row_id <= 0 or row_id in indexed[table]:
                raise ValueError(f"{table}[{index}].id must be a unique positive integer")
            indexed[table][row_id] = row

    def text(value, label, nullable=False, maximum=None):
        if nullable and value is None:
            return
        if not isinstance(value, str) or (maximum is not None and len(value) > maximum):
            raise ValueError(f"{label} must be {'null or ' if nullable else ''}text")

    def integer(value, label, minimum=0):
        if type(value) is not int or value < minimum or value > 2**53 - 1:
            raise ValueError(f"{label} must be an integer in the safe range")

    def reference(table, value, nullable=False):
        if nullable and value is None:
            return
        integer(value, f"{table} reference", 1)
        if value not in indexed[table]:
            raise ValueError(f"Invalid {table} reference: {value}")

    def date(value, label):
        text(value, label)
        try:
            datetime.strptime(value, "%Y-%m-%d")
        except ValueError as exc:
            raise ValueError(f"{label} must be a valid YYYY-MM-DD date") from exc

    for row in tables["categories"]:
        text(row["name"], "category name", maximum=60)
        if not row["name"].strip() or row["type"] not in ("locked", "flexible"):
            raise ValueError("Invalid category name or type")
        integer(row["flexibility"], "category flexibility")
        integer(row["pain_weight"], "category pain_weight", 1)
        if row["flexibility"] > 100 or row["pain_weight"] > 10 or type(row["archived"]) is not int or row["archived"] not in (0, 1):
            raise ValueError("Invalid category settings")
        text(row["created_at"], "category created_at")
        try:
            keywords = json.loads(row["voice_keywords"])
        except (TypeError, json.JSONDecodeError) as exc:
            raise ValueError("category voice_keywords must be valid JSON") from exc
        if not isinstance(keywords, list) or len(keywords) > 30 or any(
            not isinstance(word, str) or not word.strip() or len(word) > 40 for word in keywords
        ):
            raise ValueError("Invalid category voice_keywords")
        if row["icon"] not in {"wallet", "home", "food", "car", "heart", "star", "shopping", "plane", "coffee", "school", "pets", "savings"}:
            raise ValueError("Invalid category icon")

    for row in tables["income"]:
        integer(row["amount_paise"], "income.amount_paise", 1)
        text(row["note"], "income.note", nullable=True)
        date(row["income_date"], "income.income_date")
        text(row["created_at"], "income.created_at")
    allocations = {}
    for row in tables["income_allocations"]:
        reference("income", row["income_id"])
        reference("categories", row["category_id"], nullable=True)
        integer(row["amount_paise"], "income_allocations.amount_paise")
        allocations[row["income_id"]] = allocations.get(row["income_id"], 0) + row["amount_paise"]
        integer(allocations[row["income_id"]], "income allocation total")
    for row in tables["income"]:
        if allocations.get(row["id"]) != row["amount_paise"]:
            raise ValueError(f"Income {row['id']} allocations must sum exactly to its amount")

    names = set()
    for row in tables["split_templates"]:
        text(row["name"], "split template name", maximum=60)
        if not row["name"].strip() or row["name"].casefold() in names:
            raise ValueError("Split template names must be non-empty and unique")
        names.add(row["name"].casefold())
        text(row["created_at"], "split template created_at")
    percentages = {}
    for row in tables["split_template_items"]:
        reference("split_templates", row["template_id"])
        reference("categories", row["category_id"], nullable=True)
        pct = row["percent_bp"]
        integer(pct, "split_template_items.percent_bp", 1)
        if pct > 10000:
            raise ValueError("Template percent_bp must be between 1 and 10000")
        percentages[row["template_id"]] = percentages.get(row["template_id"], 0) + pct
        if percentages[row["template_id"]] > 10000:
            raise ValueError(f"Template {row['template_id']} percentages exceed 100")

    for row in tables["expenses"]:
        reference("categories", row["category_id"])
        integer(row["amount_paise"], "expenses.amount_paise", 1)
        text(row["description"], "expense description", nullable=True)
        date(row["expense_date"], "expenses.expense_date")
        text(row["created_at"], "expense created_at")
    for row in tables["transfers"]:
        reference("expenses", row["expense_id"], nullable=True)
        reference("categories", row["from_category_id"])
        reference("categories", row["to_category_id"])
        integer(row["amount_paise"], "transfers.amount_paise", 1)
        text(row["created_at"], "transfer created_at")
    return payload


def _migrate_version_1(payload: dict, allow_empty: bool = False) -> dict:
    upgraded = {**payload, "schema_version": 2, "tables": {**payload.get("tables", {})}}
    upgraded["tables"]["categories"] = [
        {**row, "voice_keywords": row.get("voice_keywords", "[]")}
        for row in upgraded["tables"].get("categories", [])
    ]
    return _migrate_version_2(upgraded, allow_empty)


def _migrate_version_2(payload: dict, allow_empty: bool = False) -> dict:
    from decimal import Decimal, InvalidOperation

    upgraded = {**payload, "schema_version": 3, "tables": {**payload.get("tables", {})}}
    items = []
    for row in upgraded["tables"].get("split_template_items", []):
        try:
            scaled = Decimal(str(row["percent"])) * 100
        except (KeyError, InvalidOperation) as exc:
            raise ValueError("Legacy template percentage must be valid") from exc
        if scaled != scaled.to_integral_value():
            raise ValueError("Legacy template percentage must have at most two decimal places")
        items.append({**row, "percent_bp": int(scaled)})
        items[-1].pop("percent", None)
    upgraded["tables"]["split_template_items"] = items
    return _migrate_version_3(upgraded, allow_empty)


def _migrate_version_3(payload: dict, allow_empty: bool = False) -> dict:
    upgraded = {**payload, "schema_version": 4, "tables": {**payload.get("tables", {})}}
    upgraded["tables"]["categories"] = [
        {**row, "icon": row.get("icon", "wallet")}
        for row in upgraded["tables"].get("categories", [])
    ]
    return _validate_current(upgraded, allow_empty)


# Add an explicit converter/validator per historical schema; all handlers
# return a current-shape payload before any database writes.
RESTORE_VERSION_HANDLERS = {1: _migrate_version_1, 2: _migrate_version_2, 3: _migrate_version_3, 4: _validate_current}


def validate_backup(payload: dict, allow_empty: bool = False) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("Not an expense-tracker backup file")
    version = payload.get("schema_version")
    handler = RESTORE_VERSION_HANDLERS.get(version) if type(version) is int else None
    if handler is None or version > SCHEMA_VERSION:
        raise ValueError(f"Unsupported schema_version {version}")
    return handler(payload, allow_empty)


def create_router(get_conn: Callable) -> APIRouter:
    router = APIRouter(prefix="/api", tags=["backup"])

    @router.get("/backup")
    def export_all(conn=Depends(get_conn)):
        data = {
            t: [dict(r) for r in conn.execute(f"SELECT * FROM {t} ORDER BY id")]
            for t in TABLES
        }
        return {
            "app": "expense-tracker",
            "schema_version": SCHEMA_VERSION,
            "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "tables": data,
        }

    @router.post("/restore")
    def import_all(payload: dict, conn=Depends(get_conn)):
        try:
            payload = validate_backup(payload, allow_empty=payload.get("confirm_empty") is True)
        except (AttributeError, TypeError, ValueError) as exc:
            raise HTTPException(422, str(exc)) from exc
        tables = payload["tables"]

        columns = {
            t: [c["name"] for c in conn.execute(f"PRAGMA table_info({t})")] for t in TABLES
        }
        try:
            for t in DELETE_ORDER:
                conn.execute(f"DELETE FROM {t}")
                conn.execute("DELETE FROM sqlite_sequence WHERE name = ?", (t,))
            for t in TABLES:
                for row in tables[t]:
                    cols = [c for c in columns[t] if c in row]
                    conn.execute(
                        f"INSERT INTO {t} ({', '.join(cols)})"
                        f" VALUES ({', '.join('?' * len(cols))})",
                        [row[c] for c in cols],
                    )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(422, f"Restore failed, database untouched: {exc}") from exc

        return {"restored": {t: len(tables[t]) for t in TABLES}}

    return router
