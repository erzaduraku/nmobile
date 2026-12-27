import { assertEquals } from 'jsr:@std/assert@1'
import { type Call, loadHandler, reply, type Route, TOKEN, withBackend } from './helpers.ts'

const handler = await loadHandler(() => import('../instagram-oauth/index.ts'))
const isExchange = (c: Call) => c.url.hostname === 'api.instagram.com'
const isSave = (c: Call) => c.method === 'POST' && c.url.pathname === '/rest/v1/instagram_accounts'

// A signed-in user and a working Instagram, unless the test's own route answers first
const works: Route = (c) => {
  if (c.url.pathname === '/auth/v1/user') return reply({ id: 'user1', aud: 'authenticated' })
  if (isExchange(c)) return reply({ access_token: 'SHORT-TOKEN', user_id: 1, permissions: ['instagram_business_basic', 'instagram_business_manage_insights'] })
  if (c.url.pathname === '/access_token') return reply({ access_token: TOKEN, expires_in: 5184000 })
  if (c.url.pathname.endsWith('/me')) return reply({ user_id: 'IG1', username: 'dyqani' })
  if (isSave(c)) return reply([], 201)
}
async function run(route: Route = () => {}, headers: Record<string, string> = { Authorization: 'Bearer user-jwt' }) {
  const { result, calls } = await withBackend({ route: (c) => route(c) || works(c) }, async () => {
    const res = await handler(new Request('http://fn.test/', { method: 'POST', headers, body: JSON.stringify({ code: 'K1#_' }) }))
    return { status: res.status, text: await res.text() }
  })
  return { ...result, calls }
}

Deno.test('no Authorization header: 401, Instagram is not called', async () => {
  const { status, calls } = await run(undefined, {})
  assertEquals(status, 401)
  assertEquals(calls.length, 0)
})

Deno.test('invalid session: 401, Instagram is not called', async () => {
  const { status, calls } = await run((c) => c.url.pathname === '/auth/v1/user' ? reply({ code: 401, msg: 'invalid JWT' }, 401) : undefined)
  assertEquals(status, 401)
  assertEquals(calls.filter(isExchange).length, 0)
})

Deno.test('invalid code: 400, nothing is saved', async () => {
  const { status, text, calls } = await run((c) => isExchange(c) ? reply({ error_type: 'OAuthException', error_message: 'Invalid authorization code' }, 400) : undefined)
  assertEquals(status, 400)
  assertEquals(JSON.parse(text).code, 'exchange')
  assertEquals(calls.filter(isSave).length, 0)
})

Deno.test('valid code: the token is saved on the server and never returned', async () => {
  const { status, text, calls } = await run()
  assertEquals(status, 200)
  assertEquals(JSON.parse(text), { username: 'dyqani', scopes: 'instagram_business_basic,instagram_business_manage_insights', missingInsights: false })
  for (const secret of [TOKEN, 'SHORT-TOKEN', 'app-secret']) assertEquals(text.includes(secret), false)
  assertEquals(new URLSearchParams(calls.find(isExchange)!.body).get('code'), 'K1')
  const saved = JSON.parse(calls.find(isSave)!.body)
  assertEquals([saved.user_id, saved.access_token], ['user1', TOKEN])
})
