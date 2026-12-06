import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(str(tmp_path / "test.db"))
    with TestClient(app) as c:
        yield c


def cat_id(client, name):
    return next(c["id"] for c in client.get("/api/categories").json() if c["name"] == name)


def seed_state(client):
    cid = cat_id(client, "Food")
    client.post("/api/income", json={
        "amount_paise": 100000, "income_date": "2026-09-01",
        "splits": [{"category_id": cid, "percent": "80"}]})
    client.post("/api/split-templates", json={
        "name": "Monthly", "items": [{"category_id": cid, "percent": "70"}]})
    r = client.post("/api/expenses", json={
        "category_id": cid, "amount_paise": 20000, "description": "groceries",
        "expense_date": "2026-09-02"}).json()
    return r


def test_backup_roundtrip(client):
    seed_state(client)
    snapshot = client.get("/api/backup").json()
    assert snapshot["app"] == "expense-tracker" and snapshot["schema_version"] == 4
    assert len(snapshot["tables"]["categories"]) == 4

    # Wipe by restoring an empty backup, then restore the snapshot.
    empty = {**snapshot, "tables": {t: [] for t in snapshot["tables"]}}
    assert client.post("/api/restore", json=empty).status_code == 422
    client.post("/api/restore", json={**empty, "confirm_empty": True})
    assert client.get("/api/budget").json()["categories"] == []
    assert client.get("/api/income").json() == []

    r = client.post("/api/restore", json=snapshot)
    assert r.status_code == 200
    assert r.json()["restored"]["categories"] == 4
    budget = client.get("/api/budget").json()
    food = next(c for c in budget["categories"] if c["name"] == "Food")
    assert food["balance_paise"] == 80000 - 20000
    assert budget["total_income_paise"] == 100000
    assert client.get("/api/expenses").json()[0]["description"] == "groceries"
    assert client.get("/api/split-templates").json()[0]["name"] == "Monthly"


def test_restore_rejects_garbage(client):
    assert client.post("/api/restore", json={"app": "photos"}).status_code == 422
    assert client.post("/api/restore", json={
        "app": "expense-tracker", "schema_version": 99, "tables": {}}).status_code == 422
    assert client.post("/api/restore", json={
        "app": "expense-tracker", "schema_version": 1, "tables": {"categories": []}}).status_code == 422
    bad = client.get("/api/backup").json()
    bad["tables"]["categories"] = [{"id": 1, "name": "X", "evil_col": 1}]
    assert client.post("/api/restore", json=bad).status_code == 422


def test_restore_failure_leaves_database_intact(client):
    seed_state(client)
    good = client.get("/api/backup").json()
    bad = client.get("/api/backup").json()
    # income_allocations referencing a nonexistent category -> FK failure mid-restore
    bad["tables"]["income_allocations"].append(
        {"id": 999, "income_id": 1, "category_id": 777, "amount_paise": 1})
    assert client.post("/api/restore", json=bad).status_code == 422
    assert client.get("/api/backup").json()["tables"] == good["tables"]


def test_restore_validates_integer_paise_and_allocation_conservation(client):
    seed_state(client)
    good = client.get("/api/backup").json()
    original = good["tables"]

    decimal = client.get("/api/backup").json()
    decimal["tables"]["income_allocations"][0]["amount_paise"] = 1.5
    assert client.post("/api/restore", json=decimal).status_code == 422

    mismatch = client.get("/api/backup").json()
    mismatch["tables"]["income_allocations"][0]["amount_paise"] += 1
    assert client.post("/api/restore", json=mismatch).status_code == 422

    missing = client.get("/api/backup").json()
    del missing["tables"]["categories"][0]["pain_weight"]
    assert client.post("/api/restore", json=missing).status_code == 422
    assert client.get("/api/backup").json()["tables"] == original


def test_restore_migrates_version_one_backup(client):
    seed_state(client)
    old = client.get("/api/backup").json()
    old["schema_version"] = 1
    for category in old["tables"]["categories"]:
        category.pop("voice_keywords")
    for item in old["tables"]["split_template_items"]:
        item["percent"] = item.pop("percent_bp") / 100
    response = client.post("/api/restore", json=old)
    assert response.status_code == 200, response.text
    assert all(c["voice_keywords"] == [] for c in client.get("/api/categories").json())


def test_restore_migrates_version_two_percentage_to_basis_points(client):
    seed_state(client)
    old = client.get("/api/backup").json()
    old["schema_version"] = 2
    for category in old["tables"]["categories"]:
        category["voice_keywords"] = "[]"
    for item in old["tables"]["split_template_items"]:
        item["percent"] = item.pop("percent_bp") / 100
    response = client.post("/api/restore", json=old)
    assert response.status_code == 200, response.text
    assert client.get("/api/backup").json()["tables"]["split_template_items"][0]["percent_bp"] == 7000
    assert all(category["icon"] == "wallet" for category in client.get("/api/backup").json()["tables"]["categories"])


def test_restore_migrates_version_three_envelope_icon(client):
    old = client.get("/api/backup").json()
    old["schema_version"] = 3
    for category in old["tables"]["categories"]:
        category.pop("icon")
    response = client.post("/api/restore", json=old)
    assert response.status_code == 200, response.text
    assert all(category["icon"] == "wallet" for category in client.get("/api/backup").json()["tables"]["categories"])
