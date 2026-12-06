// Ported 1:1 from backend/app/db.py — keep the two in sync.
// All money is integer paise (1 INR = 100 paise).

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    type        TEXT    NOT NULL CHECK (type IN ('locked', 'flexible')),
    flexibility INTEGER NOT NULL CHECK (flexibility BETWEEN 0 AND 100),
    pain_weight INTEGER NOT NULL CHECK (pain_weight BETWEEN 1 AND 10),
    voice_keywords TEXT NOT NULL DEFAULT '[]',
    icon        TEXT    NOT NULL DEFAULT 'wallet',
    archived    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS income (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    note        TEXT,
    income_date TEXT    NOT NULL,
    created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS income_allocations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    income_id    INTEGER NOT NULL REFERENCES income(id) ON DELETE CASCADE,
    category_id  INTEGER REFERENCES categories(id),
    amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0)
);

CREATE TABLE IF NOT EXISTS split_templates (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL UNIQUE,
    created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS split_template_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id INTEGER NOT NULL REFERENCES split_templates(id) ON DELETE CASCADE,
    category_id INTEGER REFERENCES categories(id),
    percent_bp  INTEGER NOT NULL CHECK (percent_bp BETWEEN 1 AND 10000)
);

CREATE TABLE IF NOT EXISTS expenses (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id  INTEGER NOT NULL REFERENCES categories(id),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    description  TEXT,
    expense_date TEXT    NOT NULL,
    created_at   TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS transfers (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    expense_id       INTEGER REFERENCES expenses(id),
    from_category_id INTEGER NOT NULL REFERENCES categories(id),
    to_category_id   INTEGER NOT NULL REFERENCES categories(id),
    amount_paise     INTEGER NOT NULL CHECK (amount_paise > 0),
    created_at       TEXT    NOT NULL
);
`

export function ensureVoiceKeywordColumn(db) {
  const rows = db.exec('PRAGMA table_info(categories)')[0]?.values ?? []
  if (!rows.some((row) => row[1] === 'voice_keywords')) {
    db.run("ALTER TABLE categories ADD COLUMN voice_keywords TEXT NOT NULL DEFAULT '[]'")
  }
}

export function ensureCategoryIconColumn(db) {
  const rows = db.exec('PRAGMA table_info(categories)')[0]?.values ?? []
  if (!rows.some((row) => row[1] === 'icon')) {
    db.run("ALTER TABLE categories ADD COLUMN icon TEXT NOT NULL DEFAULT 'wallet'")
  }
}

export function percentToBasisPoints(value) {
  if (typeof value !== 'string') throw new Error('Percentage must be entered as decimal text')
  const text = String(value)
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text)
  if (!match) throw new Error('Percentage must have at most two decimal places')
  const bp = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
  if (!Number.isSafeInteger(bp) || bp < 1 || bp > 10000) throw new Error('Percentage must be greater than 0 and at most 100')
  return bp
}

export function ensurePercentageBasisPoints(db) {
  const columns = db.exec('PRAGMA table_info(split_template_items)')[0]?.values ?? []
  if (columns.some((row) => row[1] === 'percent_bp')) return
  if (!columns.some((row) => row[1] === 'percent')) throw new Error('Template percentage column is missing')
  const legacy = db.exec('SELECT id, template_id, category_id, percent FROM split_template_items')[0]?.values ?? []
  const converted = legacy.map(([id, templateId, categoryId, percent]) => [id, templateId, categoryId, percentToBasisPoints(String(percent))])
  db.run(`CREATE TABLE split_template_items_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id INTEGER NOT NULL REFERENCES split_templates(id) ON DELETE CASCADE,
    category_id INTEGER REFERENCES categories(id),
    percent_bp INTEGER NOT NULL CHECK (percent_bp BETWEEN 1 AND 10000)
  )`)
  db.run('BEGIN')
  try {
    for (const [id, templateId, categoryId, percentBp] of converted) {
      db.run('INSERT INTO split_template_items_new (id, template_id, category_id, percent_bp) VALUES (?, ?, ?, ?)', [id, templateId, categoryId, percentBp])
    }
    db.run('DROP TABLE split_template_items')
    db.run('ALTER TABLE split_template_items_new RENAME TO split_template_items')
    db.run('COMMIT')
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  }
}

// Envelope balance: allocated + transferred-in - transferred-out - spent.
export const BALANCES_SQL = `
SELECT c.id, c.name, c.type, c.flexibility, c.pain_weight,
       COALESCE(a.allocated, 0)
     + COALESCE(tin.amount, 0)
     - COALESCE(tout.amount, 0)
     - COALESCE(e.spent, 0)               AS balance_paise,
       COALESCE(a.allocated, 0)           AS allocated_paise,
       COALESCE(e.spent, 0)               AS spent_paise
FROM categories c
LEFT JOIN (SELECT category_id, SUM(amount_paise) AS allocated
           FROM income_allocations GROUP BY category_id) a   ON a.category_id = c.id
LEFT JOIN (SELECT to_category_id AS category_id, SUM(amount_paise) AS amount
           FROM transfers GROUP BY to_category_id) tin       ON tin.category_id = c.id
LEFT JOIN (SELECT from_category_id AS category_id, SUM(amount_paise) AS amount
           FROM transfers GROUP BY from_category_id) tout    ON tout.category_id = c.id
LEFT JOIN (SELECT category_id, SUM(amount_paise) AS spent
           FROM expenses GROUP BY category_id) e             ON e.category_id = c.id
WHERE c.archived = 0
`

export const SEED = [
  ['Food', 'flexible', 60, 3],
  ['Travel', 'flexible', 40, 2],
  ['Shopping', 'flexible', 80, 1],
  ['Savings', 'locked', 0, 10],
]

// Backup/restore table order (parents first); deletes run reversed (children first).
export const TABLES = [
  'categories',
  'income',
  'income_allocations',
  'split_templates',
  'split_template_items',
  'expenses',
  'transfers',
]

export const SCHEMA_VERSION = 4
