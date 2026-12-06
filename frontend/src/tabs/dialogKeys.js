export function handleDialogKey(event, { items, activeElement, close }) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return true
  }
  if (event.key !== 'Tab' || !items.length) return false
  const first = items[0]
  const last = items[items.length - 1]
  if (event.shiftKey && activeElement === first) {
    event.preventDefault()
    last.focus()
    return true
  }
  if (!event.shiftKey && activeElement === last) {
    event.preventDefault()
    first.focus()
    return true
  }
  return false
}
