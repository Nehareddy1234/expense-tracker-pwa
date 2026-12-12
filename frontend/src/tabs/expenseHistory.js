export function filterExpenses(expenses, { categoryId = '', query = '' } = {}) {
  const search = query.trim().toLocaleLowerCase('en-IN')

  return expenses.filter((expense) => {
    const matchesCategory = !categoryId || String(expense.category_id) === String(categoryId)
    if (!matchesCategory) return false
    if (!search) return true

    return [expense.description, expense.category_name, expense.expense_date]
      .some((value) => String(value || '').toLocaleLowerCase('en-IN').includes(search))
  })
}
