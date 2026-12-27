import { assertEquals } from 'jsr:@std/assert@1'
import { isPublish, loadHandler, reply, type Route, withBackend } from './helpers.ts'

const handler = await loadHandler(() => import('../instagram-publish/index.ts'))

async function run(route: Route = () => {}) {
  const signedIn: Route = (c) => c.url.pathname === '/auth/v1/user' ? reply({ id: 'user1', aud: 'authenticated' }) : undefined
  const { result, calls } = await withBackend({ route: (c) => route(c) || signedIn(c) }, async () => {
    const res = await handler(new Request('http://fn.test/', { method: 'POST', headers: { Authorization: 'Bearer user-jwt' }, body: JSON.stringify({ image: 'data:image/jpeg;base64,/9j/', caption: 'Teksti' }) }))
    return { status: res.status, body: await res.json() }
  })
  return { ...result, published: calls.filter(isPublish).length }
}

Deno.test('manual post: returns { id, permalink }', async () => {
  assertEquals(await run(), { status: 200, body: { id: 'MEDIA1', permalink: 'https://www.instagram.com/p/X/' }, published: 1 })
})

Deno.test('manual post, connection lost during media_publish: asks to check Instagram, sent only once', async () => {
  const r = await run((c) => { if (isPublish(c)) throw new TypeError('connection reset') })
  // same text as in src/lib/supabase/functions.test.js, which checks that the app shows it unchanged
  assertEquals(r, { status: 502, body: { error: 'Nuk dihet nëse postimi doli. Kontrollo Instagramin para se të postosh sërish.', code: 'unknown_result' }, published: 1 })
})

Deno.test('manual post refused by Instagram: a clear failure with its message', async () => {
  const answer = { error: { message: 'Limit reached' } }
  assertEquals(await run((c) => isPublish(c) ? reply(answer, 400) : undefined), { status: 400, body: { error: 'Limit reached', details: answer }, published: 1 })
})
