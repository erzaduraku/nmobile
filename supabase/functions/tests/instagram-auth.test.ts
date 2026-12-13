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
    const res = await oauth(post({ code: 'used-code' }, { token: a.token }))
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
    const res = await oauth(post({ code: 'good-code#_' }, { token: a.token }))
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
