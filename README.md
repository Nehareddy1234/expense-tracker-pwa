# Expense Tracker (personal, mobile-first PWA)

A single-user envelope budget for a student: get pocket money, split it into
category envelopes, log expenses in INR, and when one envelope runs short the
app computes the least-painful way to cover the gap from your other envelopes.

The app is **fully client-side**: SQLite runs in the browser via WebAssembly
(sql.js) and the whole database is persisted to the browser's storage. It is
hosted on GitHub Pages as static files — no server, no Docker, no external
services. An optional FastAPI mode (same UI, server-side SQLite file) is kept
for local/desktop use and is what the pytest suite exercises.

## Live app

Published at <https://nehareddy1234.github.io/expense-tracker-pwa/> via GitHub
Actions. Each push to `main` runs the frontend tests, builds the static site,
and deploys the build artifact. Generated `docs/` output is not committed.
For Vercel, choose the `frontend` project; Vercel builds to `frontend/dist/`.

**Your data lives in that browser only.** Clearing site data or switching
device/browser loses it — use *Data → Download JSON backup* regularly and
restore it anywhere.

## Run it (local dev / build)

```powershell
cd Expense_tracker\frontend
npm install
npm run dev        # Vite dev server, app runs entirely in the browser
npm run build      # -> ../docs (generated deployment output; do not commit)
```

## Run it (optional FastAPI mode)

Build the UI first, then serve it from `docs/` alongside the optional
server-side JSON API backed by one SQLite file:

```powershell
cd Expense_tracker
cd frontend; npm ci; npm run build; cd ..
python -m venv .venv                 # once
.venv\Scripts\activate
pip install -r requirements.txt      # once
python -m uvicorn backend.app.main:app --reload
```

Open **http://127.0.0.1:8000**. API docs at **/docs**. The database file is
created automatically at `data/expenses.db`; override with the
`EXPENSE_DB_PATH` environment variable. (The built UI itself always talks to
the in-browser engine; the API is used by tests and power users.)

### Tests

```powershell
.venv\Scripts\python -m pytest       # backend unit + API integration tests
cd frontend
npm test                              # browser logic unit tests (Vitest)
```

## How it works

**Envelope model.** Every category has a balance = allocated + received via
rebalancing − given via rebalancing − spent. Money is integer **paise**
everywhere (₹1 = 100 paise); the UI converts for display.

**Categories** are user-defined with `type` (locked or flexible),
`flexibility` 0–100% (how much of its balance it may lend) and `pain_weight`
1–10 (how much you dislike touching it). Categories are **archived, never
deleted**, so history survives. On first run: Food, Travel, Shopping,
Savings (Savings is locked).

**Income** is split across envelopes by amount or percentage; the split must
not exceed the income and any leftover lands in **Unallocated**. Splits can be
saved as reusable percentage **templates**.

**Expenses are never blocked** — the money is already spent, so logging always
succeeds. If the expense exceeds the category balance, the response carries a
proposed reallocation plan and the UI shows it in plain language. Accept it,
edit the amounts, or decline (the envelope then shows as overspent). If no
feasible plan exists, the UI says so and offers to log it as an overspend.
Every applied move is written to the `transfers` table with a timestamp.

**Set budgets** (Budget tab → *Set budgets*) — type the amount you want in each
envelope and the app moves the money to match: envelopes you leave above their
target donate first (lowest pain first), and idle Unallocated money tops up
the rest. Unallocated funding re-tags the income ledger (so allocations always
still sum to income); envelope-to-envelope moves land in the transfer log. If
the targets need more money than exists, the plan says exactly what's short
and refuses to apply (`POST /api/budget/plan` to preview, `/api/budget/apply`
to execute).

**Optimizer.** The reallocation model:

```
minimize    sum(x_i * pain_i)            # total regret of lending
subject to  sum(x_i) >= deficit          # cover the gap
            0 <= x_i <= balance_i * flexibility_i / 100
            x_i = 0 for locked categories
```

Both optimizers solve this linear model exactly by filling integer-paise
capacity in ascending pain order. Ties use larger capacity, then category ID,
so browser and backend plans match deterministically. Shared test fixtures
check parity. The returned pain score is a display metric; amounts and moves
remain integer paise.

## Backup / restore

Data → “Download JSON backup” saves every table to one file; “Restore”
replaces the current database with it (atomic — a bad file leaves the DB
untouched). Same tables and format in both modes, so a backup from the FastAPI
mode restores into the browser and vice versa.

## Install as an app (PWA)

Open the site in Chrome (Android) → menu → *Add to Home screen*; Safari
(iPhone) → Share → *Add to Home Screen*. Runs standalone, fully offline: the
service worker caches the shell and all data lives on-device.

The first voice transcription needs the self-hosted Whisper tiny files to be cached.
Open the app while connected, launch **Quick add by voice**, and wait for the local model
to finish loading before relying on Whisper offline. Transcription then runs in a browser
worker with the local WASM runtime; remote model sources are disabled.

### Voice quick add shortcuts

- **Android:** install the PWA, then long-press its home-screen icon and choose **Quick add by voice**.
- **iPhone:** in Shortcuts, add **Dictate Text**, then **Open URLs** using this URL format
  (replace the placeholders and URL-encode the dictated text):
  `https://<user>.github.io/<repo>/?say=<URL-encoded dictated text>`

The direct voice route is `https://<user>.github.io/<repo>/?quick=voice`. Both routes clear
their query string immediately after reading it and require review before saving an expense.

## Layout

```
docs/                 # generated UI build, deployed by GitHub Actions
frontend/
  src/local/
    schema.js         # SQLite schema + balance SQL (mirror of backend/app/db.py)
    engine.js         # in-browser /api/* implementation over sql.js + localStorage
    optimizer.js      # greedy least-pain rebalancing (mirror of backend optimizer)
  src/                # React tabs (Budget/Spend/Income/Envelopes/Data)
  public/             # manifest, service worker, icons, .nojekyll
backend/app/
  config.py           # EXPENSE_DB_PATH
  db.py               # schema (auto-created), balance SQL
  optimizer.py        # pure integer-paise reallocation model
  categories_api.py   # CRUD + archive + seed
  income_api.py       # income splits + templates
  expenses_api.py     # logging, budget summary, rebalance, transfer log
  backup_api.py       # JSON export/import
  main.py             # create_app() wiring everything
backend/tests/        # pytest, one file per step
```
