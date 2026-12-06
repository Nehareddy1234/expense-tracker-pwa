export function readQuickIntent(location, history) {
  const params = new URLSearchParams(location.search)
  if (!params.has('quick') && !params.has('say')) return null
  const intent = params.has('say')
    ? { text: params.get('say') || '' }
    : params.get('quick') === 'voice' ? { text: null } : null
  history.replaceState(history.state, '', `${location.pathname}${location.hash}`)
  return intent
}
