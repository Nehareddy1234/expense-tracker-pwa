import { TABLES } from '../local/schema.js'

const TABLE_LABELS = {
  categories: 'Envelopes',
  income: 'Income entries',
  income_allocations: 'Income splits',
  split_templates: 'Split templates',
  split_template_items: 'Template items',
  expenses: 'Expenses',
  transfers: 'Money moves',
}

export function summarizeBackup(payload) {
  const counts = TABLES.map((table) => ({
    table,
    label: TABLE_LABELS[table] || table.replaceAll('_', ' '),
    count: payload.tables[table].length,
  }))

  return {
    exportedAt: payload.exported_at || null,
    counts,
    isEmpty: counts.every(({ count }) => count === 0),
  }
}
