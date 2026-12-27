// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const invokeFn = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/client.js', () => ({ supabase: null, supabaseReady: false }))
vi.mock('@/lib/supabase/functions.js', () => ({ invokeFn, friendlyError: (j) => j.error }))

import { finishInstagramLogin } from './instagram.js'

const BAD_STATE = 'Lidhja e Instagramit u anulua (state i pavlefshëm). Provo sërish.'
const open = (search) => history.replaceState({ nm: 1 }, '', '/' + search)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  invokeFn.mockReset().mockResolvedValue({ username: 'dyqani' })
})
afterEach(() => open(''))

describe('finishInstagramLogin', () => {
  it('exchanges the code when the state matches, then clears the saved state and the URL', async () => {
    localStorage.setItem('nm_ig_state', 'abc')
    sessionStorage.setItem('nm_ig_state', 'abc')
    open('?code=K1&state=abc')
    await expect(finishInstagramLogin()).resolves.toEqual({ username: 'dyqani' })
    expect(invokeFn).toHaveBeenCalledTimes(1)
    expect(invokeFn).toHaveBeenCalledWith('instagram-oauth', { code: 'K1' })
    expect(localStorage.getItem('nm_ig_state')).toBeNull()
    expect(sessionStorage.getItem('nm_ig_state')).toBeNull()
    expect(location.search).toBe('')
    expect(history.state).toEqual({ nm: 1 })
  })

  it('accepts a state saved in sessionStorage', async () => {
    sessionStorage.setItem('nm_ig_state', 'abc')
    open('?code=K1&state=abc')
    await finishInstagramLogin()
    expect(invokeFn).toHaveBeenCalledTimes(1)
  })

  it("ignores the '#_' Instagram appends to the state", async () => {
    localStorage.setItem('nm_ig_state', 'abc')
    open('?code=K1&state=abc%23_')
    await finishInstagramLogin()
    expect(invokeFn).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the state does not match', 'abc', '?code=K1&state=other'],
    ['no state was saved', null, '?code=K1&state=abc'],
    ['the URL has no state', 'abc', '?code=K1'],
    ['both states are missing', null, '?code=K1'],
  ])('rejects the login when %s', async (_name, saved, search) => {
    if (saved) localStorage.setItem('nm_ig_state', saved)
    open(search)
    await expect(finishInstagramLogin()).rejects.toThrow(BAD_STATE)
    expect(invokeFn).not.toHaveBeenCalled()
  })

  it('reports a login cancelled by the user', async () => {
    localStorage.setItem('nm_ig_state', 'abc')
    open('?error=access_denied&error_reason=user_denied&state=abc')
    await expect(finishInstagramLogin()).rejects.toThrow(/^Lidhja e Instagramit u anulua\.$/)
    expect(invokeFn).not.toHaveBeenCalled()
    expect(location.search).toBe('')
  })

  it('does nothing when the app is opened without a code', async () => {
    localStorage.setItem('nm_ig_state', 'abc')
    open('')
    await expect(finishInstagramLogin()).resolves.toBeNull()
    expect(invokeFn).not.toHaveBeenCalled()
    expect(localStorage.getItem('nm_ig_state')).toBe('abc')
  })
})
