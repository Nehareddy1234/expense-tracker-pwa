import { describe, expect, it, vi } from 'vitest'
import { readQuickIntent } from './quickRoute.js'

describe('voice quick route', () => {
  it('reads shortcut text and clears the query before a refresh can repeat it', () => {
    const history = { state: { key: 'value' }, replaceState: vi.fn() }
    const location = { search: '?say=250%20chai', pathname: '/expense/', hash: '#home' }
    expect(readQuickIntent(location, history)).toEqual({ text: '250 chai' })
    expect(history.replaceState).toHaveBeenCalledWith(history.state, '', '/expense/#home')
  })

  it('opens the voice route or leaves unrelated URLs alone', () => {
    const history = { state: null, replaceState: vi.fn() }
    expect(readQuickIntent({ search: '?quick=voice', pathname: '/', hash: '' }, history)).toEqual({ text: null })
    expect(readQuickIntent({ search: '', pathname: '/', hash: '' }, history)).toBeNull()
    expect(history.replaceState).toHaveBeenCalledTimes(1)
  })
})
