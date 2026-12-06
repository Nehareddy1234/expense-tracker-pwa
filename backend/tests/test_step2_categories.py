import sqlite3

import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app
from backend.app import db


@pytest.fixture
def client(tmp_path):
    app = create_app(str(tmp_path / "test.db"))
    with TestClient(app) as c:
        yield c


def get_cat(client, name):
    cats = client.get("/api/categories", params={"include_archived": True}).json()
    return next(c for c in cats if c["name"] == name)


def test_seed_on_first_run(client):
    cats = client.get("/api/categories").json()
    assert [c["name"] for c in cats] == ["Food", "Travel", "Shopping", "Savings"]
    savings = get_cat(client, "Savings")
    assert savings["type"] == "locked"
    assert savings["pain_weight"] == 10


def test_existing_database_gets_voice_keyword_column(tmp_path):
    conn = sqlite3.connect(tmp_path / "legacy.db")
    conn.execute("CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, flexibility INTEGER NOT NULL, pain_weight INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)")
    conn.execute("INSERT INTO categories (name, type, flexibility, pain_weight, created_at) VALUES ('Food', 'flexible', 50, 3, '2026-01-01')")
    db.init_db(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(categories)")}
    assert "voice_keywords" in columns
    assert "icon" in columns
    assert conn.execute("SELECT voice_keywords FROM categories").fetchone()[0] == "[]"
    assert conn.execute("SELECT icon FROM categories").fetchone()[0] == "wallet"
    conn.close()


def test_existing_database_migrates_template_percent_to_basis_points(tmp_path):
    conn = sqlite3.connect(tmp_path / "legacy-split.db")
    conn.execute("CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, flexibility INTEGER NOT NULL, pain_weight INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)")
    conn.execute("CREATE TABLE split_templates (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL)")
    conn.execute("CREATE TABLE split_template_items (id INTEGER PRIMARY KEY, template_id INTEGER NOT NULL REFERENCES split_templates(id), category_id INTEGER REFERENCES categories(id), percent REAL NOT NULL)")
    conn.execute("INSERT INTO categories (name, type, flexibility, pain_weight, created_at) VALUES ('Food', 'flexible', 50, 3, '2026-01-01')")
    conn.execute("INSERT INTO split_templates VALUES (1, 'Monthly', '2026-01-01')")
    conn.execute("INSERT INTO split_template_items VALUES (1, 1, 1, 33.3)")
    db.init_db(conn)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(split_template_items)")}
    assert "percent_bp" in columns and "percent" not in columns
    assert conn.execute("SELECT percent_bp FROM split_template_items").fetchone()[0] == 3330
    conn.close()


def test_no_reseed_after_archive(tmp_path):
    path = str(tmp_path / "test.db")
    with TestClient(create_app(path)) as c:
        cid = get_cat(c, "Food")["id"]
        assert c.post(f"/api/categories/{cid}/archive").status_code == 200
    # Restart: seeding must not resurrect the archived default.
    with TestClient(create_app(path)) as c:
        assert all(x["name"] != "Food" for x in c.get("/api/categories").json())


def test_create_duplicate_and_validation(client):
    body = {"name": "Movies", "type": "flexible", "flexibility": 50, "pain_weight": 4}
    r = client.post("/api/categories", json=body)
    assert r.status_code == 201
    assert r.json()["archived"] is False
    assert client.post("/api/categories", json={**body, "name": "movies"}).status_code == 409
    assert client.post("/api/categories", json={**body, "flexibility": 101}).status_code == 422
    assert client.post("/api/categories", json={**body, "pain_weight": 0}).status_code == 422
    assert client.post("/api/categories", json={**body, "type": "semi-locked"}).status_code == 422


def test_update(client):
    cid = get_cat(client, "Shopping")["id"]
    r = client.put(f"/api/categories/{cid}", json={"name": "Clothes", "type": "locked"})
    assert r.status_code == 200
    assert r.json()["name"] == "Clothes" and r.json()["type"] == "locked"
    assert client.put("/api/categories/9999", json={"name": "X"}).status_code == 404


def test_category_voice_keywords_are_validated_and_persisted(client):
    created = client.post("/api/categories", json={
        "name": "Cafe", "type": "flexible", "flexibility": 30, "pain_weight": 2,
        "voice_keywords": ["chai", "coffee"],
    })
    assert created.status_code == 201
    cid = created.json()["id"]
    assert created.json()["voice_keywords"] == ["chai", "coffee"]
    updated = client.put(f"/api/categories/{cid}", json={"voice_keywords": ["tea"]})
    assert updated.json()["voice_keywords"] == ["tea"]
    assert client.put(f"/api/categories/{cid}", json={"voice_keywords": ["chai", "Chai"]}).status_code == 422


def test_category_icon_is_validated_and_persisted(client):
    created = client.post("/api/categories", json={
        "name": "Home", "type": "locked", "flexibility": 0, "pain_weight": 10, "icon": "home",
    })
    assert created.status_code == 201
    cid = created.json()["id"]
    assert created.json()["icon"] == "home"
    assert client.put(f"/api/categories/{cid}", json={"icon": "car"}).json()["icon"] == "car"
    assert client.put(f"/api/categories/{cid}", json={"icon": "not-an-icon"}).status_code == 422


def test_funded_envelope_creation_moves_exact_paise_atomically(client):
    categories = {c["name"]: c["id"] for c in client.get("/api/categories").json()}
    client.post("/api/income", json={
        "amount_paise": 10000, "income_date": "2026-09-01",
        "splits": [{"category_id": categories["Food"], "amount_paise": 6000},
                   {"category_id": categories["Travel"], "amount_paise": 4000}],
    })
    created = client.post("/api/categories/funded", json={
        "name": "Coffee", "type": "flexible", "flexibility": 30, "pain_weight": 4,
        "icon": "coffee", "budget_paise": 3000,
        "funding": [{"category_id": categories["Food"], "amount_paise": 1000},
                    {"category_id": categories["Travel"], "amount_paise": 2000}],
    })
    assert created.status_code == 201, created.text
    balances = {c["name"]: c["balance_paise"] for c in client.get("/api/budget").json()["categories"]}
    assert balances["Coffee"] == 3000 and balances["Food"] == 5000 and balances["Travel"] == 2000
    before = client.get("/api/backup").json()["tables"]["categories"]
    bad = client.post("/api/categories/funded", json={
        "name": "Too much", "type": "flexible", "flexibility": 30, "pain_weight": 4,
        "budget_paise": 5001, "funding": [{"category_id": categories["Food"], "amount_paise": 5001}],
    })
    assert bad.status_code == 422
    assert client.get("/api/backup").json()["tables"]["categories"] == before


def test_balance_edit_and_archive_move_funds_explicitly(client):
    categories = {c["name"]: c["id"] for c in client.get("/api/categories").json()}
    food, travel = categories["Food"], categories["Travel"]
    client.post("/api/income", json={
        "amount_paise": 10000, "income_date": "2026-09-01",
        "splits": [{"category_id": food, "amount_paise": 6000}, {"category_id": travel, "amount_paise": 4000}],
    })
    assert client.post(f"/api/categories/{food}/balance", json={
        "target_balance_paise": 7000, "moves": [{"category_id": travel, "amount_paise": 1000}],
    }).status_code == 200
    before = {c["name"]: c["balance_paise"] for c in client.get("/api/budget").json()["categories"]}
    assert before == {"Food": 7000, "Travel": 3000, "Shopping": 0, "Savings": 0}
    # Moving down sends the exact difference to the chosen destination.
    assert client.post(f"/api/categories/{food}/balance", json={
        "target_balance_paise": 5000, "moves": [{"category_id": travel, "amount_paise": 2000}],
    }).status_code == 200
    assert client.post(f"/api/categories/{food}/archive").status_code == 422
    archived = client.post(f"/api/categories/{food}/archive", json={"to_category_id": travel})
    assert archived.status_code == 200 and archived.json()["archived"] is True
    balances = {c["name"]: c["balance_paise"] for c in client.get("/api/budget").json()["categories"]}
    assert balances["Travel"] == 10000


def test_archive_preserves_history_and_frees_name(client):
    cid = get_cat(client, "Travel")["id"]
    conn = sqlite3.connect(str(client.app.state.db_path))
    conn.execute(
        "INSERT INTO expenses (category_id, amount_paise, expense_date, created_at)"
        " VALUES (?, 150000, '2026-09-20', '2026-09-20T10:00:00+00:00')",
        (cid,),
    )
    conn.commit()
    conn.close()

    assert client.post(f"/api/categories/{cid}/archive").json()["archived"] is True
    assert all(c["name"] != "Travel" for c in client.get("/api/categories").json())
    archived = [c for c in client.get("/api/categories", params={"include_archived": True}).json()
                if c["name"] == "Travel"]
    assert archived and archived[0]["id"] == cid
    # History untouched.
    conn = sqlite3.connect(str(client.app.state.db_path))
    assert conn.execute("SELECT SUM(amount_paise) FROM expenses WHERE category_id = ?", (cid,)).fetchone()[0] == 150000
    conn.close()
    # Name is reusable once archived...
    r = client.post("/api/categories", json={"name": "Travel", "type": "flexible",
                                             "flexibility": 30, "pain_weight": 2})
    assert r.status_code == 201
    # ...but unarchiving then collides.
    assert client.post(f"/api/categories/{cid}/unarchive").status_code == 409
    new_id = r.json()["id"]
    assert client.delete(f"/api/categories/{new_id}").status_code == 405  # no delete route
    assert client.post(f"/api/categories/{new_id}/archive").status_code == 200
    assert client.post(f"/api/categories/{cid}/unarchive").json()["archived"] is False
