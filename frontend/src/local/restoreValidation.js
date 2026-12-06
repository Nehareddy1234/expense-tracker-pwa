import { SCHEMA_VERSION, TABLES } from './schema.js'

const definitions = {
  categories: ['id', 'name', 'type', 'flexibility', 'pain_weight', 'voice_keywords', 'icon', 'archived', 'created_at'],
  income: ['id', 'amount_paise', 'note', 'income_date', 'created_at'],
  income_allocations: ['id', 'income_id', 'category_id', 'amount_paise'],
  split_templates: ['id', 'name', 'created_at'],
  split_template_items: ['id', 'template_id', 'category_id', 'percent_bp'],
  expenses: ['id', 'category_id', 'amount_paise', 'description', 'expense_date', 'created_at'],
  transfers: ['id', 'expense_id', 'from_category_id', 'to_category_id', 'amount_paise', 'created_at'],
}
const fail = (message) => { throw new Error(message) }
const isInt = (value, min = 0) => Number.isSafeInteger(value) && value >= min
const isDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

function validateCurrent(payload, { allowEmpty = false } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.app !== 'expense-tracker') fail('Not an expense-tracker backup file')
  if (payload.schema_version !== SCHEMA_VERSION) fail(`Unsupported schema_version ${payload.schema_version}`)
  if (payload.exported_at !== undefined && typeof payload.exported_at !== 'string') fail('exported_at must be text')
  const tables = payload.tables
  if (!tables || typeof tables !== 'object' || Array.isArray(tables) || !TABLES.every((t) => Array.isArray(tables[t]))) {
    fail(`Backup must contain table arrays: ${TABLES.join(', ')}`)
  }
  if (!allowEmpty && TABLES.every((table) => tables[table].length === 0)) fail('This backup is empty; explicitly confirm restoring an empty backup')
  const maps = Object.fromEntries(TABLES.map((t) => [t, new Map()]))
  for (const table of TABLES) {
    const fields = definitions[table]
    for (const [index, row] of tables[table].entries()) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) fail(`${table}[${index}] must be an object`)
      if (Object.keys(row).length !== fields.length || fields.some((field) => !(field in row))) fail(`${table}[${index}] must contain exactly: ${fields.join(', ')}`)
      if (!isInt(row.id, 1) || maps[table].has(row.id)) fail(`${table}[${index}].id must be a unique positive safe integer`)
      maps[table].set(row.id, row)
    }
  }
  const ref = (table, id, nullable = false) => {
    if (nullable && id === null) return
    if (!isInt(id, 1) || !maps[table].has(id)) fail(`Invalid ${table} reference: ${id}`)
  }
  const text = (value, label, { nullable = false, max = Infinity } = {}) => {
    if (nullable && value === null) return
    if (typeof value !== 'string' || value.length > max) fail(`${label} must be ${nullable ? 'null or ' : ''}text`)
  }
  const money = (value, label, min = 0) => { if (!isInt(value, min)) fail(`${label} must be an integer paise amount`) }
  for (const row of tables.categories) {
    text(row.name, 'category name', { max: 60 })
    if (!row.name.trim() || !['locked', 'flexible'].includes(row.type)) fail('Invalid category name or type')
    if (!isInt(row.flexibility) || row.flexibility > 100 || !isInt(row.pain_weight, 1) || row.pain_weight > 10 || ![0, 1].includes(row.archived)) fail('Invalid category settings')
    let keywords
    try { keywords = JSON.parse(row.voice_keywords) } catch { fail('category voice_keywords must be valid JSON') }
    if (typeof row.voice_keywords !== 'string' || !Array.isArray(keywords) || keywords.length > 30 ||
        keywords.some((word) => typeof word !== 'string' || !word.trim() || word.length > 40)) fail('Invalid category voice_keywords')
    if (typeof row.icon !== 'string' || !['wallet', 'home', 'food', 'car', 'heart', 'star', 'shopping', 'plane', 'coffee', 'school', 'pets', 'savings'].includes(row.icon)) fail('Invalid category icon')
    text(row.created_at, 'category created_at')
  }
  for (const row of tables.income) {
    money(row.amount_paise, 'income.amount_paise', 1); text(row.note, 'income.note', { nullable: true });
    if (!isDate(row.income_date)) fail('income.income_date must be a valid YYYY-MM-DD date')
    text(row.created_at, 'income.created_at')
  }
  const allocationTotals = new Map()
  for (const row of tables.income_allocations) {
    ref('income', row.income_id); ref('categories', row.category_id, true); money(row.amount_paise, 'income_allocations.amount_paise')
    const next = (allocationTotals.get(row.income_id) ?? 0) + row.amount_paise
    if (!Number.isSafeInteger(next)) fail('Income allocations exceed safe integer paise range')
    allocationTotals.set(row.income_id, next)
  }
  for (const row of tables.income) if (allocationTotals.get(row.id) !== row.amount_paise) fail(`Income ${row.id} allocations must sum exactly to its amount`)
  const templateNames = new Set()
  for (const row of tables.split_templates) {
    text(row.name, 'split template name', { max: 60 }); text(row.created_at, 'split template created_at')
    if (!row.name.trim() || templateNames.has(row.name.toLowerCase())) fail('Split template names must be non-empty and unique')
    templateNames.add(row.name.toLowerCase())
  }
  const templateTotals = new Map()
  for (const row of tables.split_template_items) {
    ref('split_templates', row.template_id); ref('categories', row.category_id, true)
    if (!isInt(row.percent_bp, 1) || row.percent_bp > 10000) fail('Template percent_bp must be an integer from 1 to 10000')
    const total = (templateTotals.get(row.template_id) ?? 0) + row.percent_bp
    if (total > 10000) fail(`Template ${row.template_id} percentages exceed 100`)
    templateTotals.set(row.template_id, total)
  }
  for (const row of tables.expenses) {
    ref('categories', row.category_id); money(row.amount_paise, 'expenses.amount_paise', 1)
    text(row.description, 'expense description', { nullable: true }); text(row.created_at, 'expense created_at')
    if (!isDate(row.expense_date)) fail('expenses.expense_date must be a valid YYYY-MM-DD date')
  }
  for (const row of tables.transfers) {
    ref('expenses', row.expense_id, true); ref('categories', row.from_category_id); ref('categories', row.to_category_id)
    money(row.amount_paise, 'transfers.amount_paise', 1); text(row.created_at, 'transfer created_at')
  }
  return payload
}

// Future schema versions add explicit migration handlers here. Each handler
// validates and returns a current-shape payload before any database writes.
function migrateVersion1(payload, options) {
  const upgraded = JSON.parse(JSON.stringify(payload))
  upgraded.schema_version = 2
  for (const category of upgraded.tables?.categories ?? []) category.voice_keywords ??= '[]'
  return migrateVersion2(upgraded, options)
}

function migrateVersion2(payload, options) {
  const upgraded = JSON.parse(JSON.stringify(payload))
  upgraded.schema_version = 3
  for (const item of upgraded.tables?.split_template_items ?? []) {
    const text = String(item.percent)
    const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text)
    if (!match) fail('Legacy template percentage must have at most two decimal places')
    item.percent_bp = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
    delete item.percent
  }
  return migrateVersion3(upgraded, options)
}

function migrateVersion3(payload, options) {
  const upgraded = JSON.parse(JSON.stringify(payload))
  upgraded.schema_version = 4
  for (const category of upgraded.tables?.categories ?? []) category.icon ??= 'wallet'
  return validateCurrent(upgraded, options)
}

const RESTORE_VERSION_HANDLERS = { 1: migrateVersion1, 2: migrateVersion2, 3: migrateVersion3, 4: validateCurrent }

export function validateBackup(payload, options = {}) {
  const version = payload?.schema_version
  const handler = RESTORE_VERSION_HANDLERS[version]
  if (!Number.isInteger(version) || !handler || version > SCHEMA_VERSION) fail(`Unsupported schema_version ${version}`)
  return handler(payload, options)
}
