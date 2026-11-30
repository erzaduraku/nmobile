// instagram-oauth and instagram-refresh: who may call them, what is stored, and that the token
// never becomes readable from the browser.
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { handler as oauth } from '../instagram-oauth/handler.ts'
import { handler as refresh } from '../instagram-refresh/handler.ts'
import {
  ANON_KEY,
  json,
  mockExternal,
  newUser,
  post,
  service,
  SERVICE_KEY,
  test,
} from './helpers.ts'

Deno.env.set('INSTAGRAM_APP_ID', 'test-app')
Deno.env.set('INSTAGRAM_APP_SECRET', 'test-secret')
Deno.env.set('INSTAGRAM_REDIRECT_URI', 'http://localhost:5173/')

// A server-issued OAuth state for this user (instagram-oauth { action: 'start' }).
async function startState(token: string) {
  const res = await oauth(post({ action: 'start' }, { token }))
  assertEquals(res.status, 200)
  const { state } = await res.json()
  assert(typeof state === 'string' && state.length >= 32)
  return state as string
}

test('oauth rejects a request without a logged-in user', async () => {
  assertEquals((await oauth(post({ code: 'abc' }))).status, 401)
})

test('oauth rejects the public anon key used as a user token', async () => {
  assertEquals((await oauth(post({ code: 'abc' }, { token: ANON_KEY }))).status, 401)
})

test('oauth reports a failed code exchange and stores nothing', async () => {
  const a = await newUser()
  const ext = mockExternal((url) =>
    url.hostname === 'api.instagram.com'
      ? json({ error_message: 'This authorization code has been used' }, 400)
      : undefined,
  )
  try {
    const state = await startState(a.token)
    const res = await oauth(post({ code: 'used-code-1', state }, { token: a.token }))
    assertEquals(res.status, 400)
    assertEquals((await res.json()).code, 'exchange')
    const { data } = await service()
      .from('instagram_accounts')
      .select('user_id')
      .eq('user_id', a.id)
    assertEquals(data?.length, 0)
  } finally {
    ext.restore()
  }
})

test('oauth stores the account for the calling user only, and the token stays hidden from the browser', async () => {
  const a = await newUser(),
    b = await newUser()
  const ext = mockExternal((url) => {
    if (url.hostname === 'api.instagram.com')
      return json({
        access_token: 'short',
        user_id: 1784,
        permissions: ['instagram_business_basic', 'instagram_business_content_publish'],
      })
    if (url.hostname === 'graph.instagram.com' && url.pathname === '/access_token')
      return json({ access_token: 'long-lived-secret', expires_in: 5184000 })
    if (url.hostname === 'graph.instagram.com' && url.pathname.endsWith('/me'))
      return json({ user_id: '1784', username: 'shop_a' })
    return undefined
  })
  try {
    const state = await startState(a.token)
    const res = await oauth(
      post({ code: 'good-code-1#_', state: state + '#_' }, { token: a.token }),
    )
    assertEquals(res.status, 200)
    const body = await res.json()
    assertEquals(body.username, 'shop_a')
    assertEquals(body.missingInsights, true, 'a missing statistics permission is reported')
    assert(
      !JSON.stringify(body).includes('long-lived-secret'),
      'the token is not returned to the browser',
    )

    const stored = await service()
      .from('instagram_accounts')
      .select('user_id, access_token')
      .eq('user_id', a.id)
      .single()
    assertEquals(stored.data?.access_token, 'long-lived-secret')
    // the owner can see the connection but not the token; another user sees nothing
    assertEquals((await a.client.from('instagram_accounts').select('username')).data, [
      { username: 'shop_a' },
    ])
    assert(
      (await a.client.from('instagram_accounts').select('access_token')).error,
      'the owner cannot read the token',
    )
    assertEquals((await b.client.from('instagram_accounts').select('username')).data, [])
  } finally {
    ext.restore()
  }
})

test('oauth requires a valid, own, unexpired, unused state and never calls Instagram otherwise', async () => {
  const a = await newUser(),
    b = await newUser()
  const ext = mockExternal(() => undefined) // any Instagram call fails the test
  try {
    const code = 'some-code-123'
    // missing and malformed state
    assertEquals((await oauth(post({ code }, { token: a.token }))).status, 400)
    assertEquals((await oauth(post({ code, state: 'x' }, { token: a.token }))).status, 400)
    // a well-formed state the server never issued
    const fake = 'A'.repeat(43)
    const r1 = await oauth(post({ code, state: fake }, { token: a.token }))
    assertEquals(r1.status, 400)
    assertEquals((await r1.json()).code, 'state')
    // B's state cannot be used by A (login CSRF), and is not consumed by that attempt
    const sb = await startState(b.token)
    assertEquals((await oauth(post({ code, state: sb }, { token: a.token }))).status, 400)
    // an expired state is rejected
    const sa = await startState(a.token)
    const { hashState } = await import('../instagram-oauth/handler.ts')
    await service()
      .from('instagram_oauth_states')
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq('state_hash', await hashState(sa))
    assertEquals((await oauth(post({ code, state: sa }, { token: a.token }))).status, 400)
    assertEquals(ext.calls.length, 0)
    // the browser cannot read or write the state table
    assertEquals((await a.client.from('instagram_oauth_states').select('*')).data ?? [], [])
    assert(
      (
        await a.client
          .from('instagram_oauth_states')
          .insert({ state_hash: 'x', user_id: a.id, expires_at: new Date().toISOString() })
      ).error,
    )
  } finally {
    ext.restore()
  }
})

test('an OAuth state works only once', async () => {
  const a = await newUser()
  const ext = mockExternal((url) =>
    url.hostname === 'api.instagram.com' ? json({ error_message: 'bad code' }, 400) : undefined,
  )
  try {
    const state = await startState(a.token)
    assertEquals(
      (await (await oauth(post({ code: 'code-0001', state }, { token: a.token }))).json()).code,
      'exchange',
    )
    const again = await oauth(post({ code: 'code-0002', state }, { token: a.token }))
    assertEquals(again.status, 400)
    assertEquals((await again.json()).code, 'state')
    assertEquals(ext.calls.length, 1)
  } finally {
    ext.restore()
  }
})

test('refresh is only callable with the service role key', async () => {
  const a = await newUser()
  assertEquals((await refresh(post({}))).status, 403)
  assertEquals((await refresh(post({}, { token: a.token }))).status, 403)
  assertEquals((await refresh(post({}, { token: ANON_KEY }))).status, 403)
  const ext = mockExternal(() => undefined) // no token is near expiry, so Instagram is not called
  try {
    const ok = await refresh(post({}, { token: SERVICE_KEY }))
    assertEquals(ok.status, 200)
  } finally {
    ext.restore()
  }
})
