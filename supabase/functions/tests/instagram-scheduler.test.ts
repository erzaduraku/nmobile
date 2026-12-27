import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1'
import { type Call, isGraph, isPublish, isStatus, loadHandler, reply, type Route, type Row, SCHEDULER_SECRET, withBackend } from './helpers.ts'

const handler = await loadHandler(() => import('../instagram-scheduler/index.ts'))
const ago = (min: number) => new Date(Date.now() - min * 60e3).toISOString()
const planned = (more: Row = {}): Row => ({ id: 'p1', user_id: 'user1', status: 'scheduled', scheduled_at: ago(1), updated_at: ago(60), image_path: 'user1/p1.jpg', caption: 'Teksti', type: 'post', ...more })

async function run(posts: Row[], route?: Route, secret: string | null = SCHEDULER_SECRET) {
  const headers: Record<string, string> = secret === null ? {} : { 'x-scheduler-secret': secret }
  const { result, calls } = await withBackend({ posts, route }, async () => {
    const res = await handler(new Request('http://fn.test/', { method: 'POST', headers, body: '{}' }))
    return { status: res.status, body: await res.json() }
  })
  return { ...result, calls }
}
const patches = (c: Call) => c.method === 'PATCH' && c.url.pathname === '/rest/v1/posts' ? JSON.parse(c.body).status : undefined

for (const [name, secret] of [['missing', null], ['wrong', 'nope']] as const) {
  Deno.test(`${name} secret: 403, nothing is touched`, async () => {
    const posts = [planned()]
    const { status, calls } = await run(posts, undefined, secret)
    assertEquals(status, 403)
    assertEquals(posts[0].status, 'scheduled')
    assertEquals(calls.map((c) => c.url.pathname), ['/rest/v1/rpc/check_scheduler_secret'])
  })
}

Deno.test('due post: published once and saved as posted', async () => {
  const posts = [planned(), planned({ id: 'later', scheduled_at: ago(-60) })]
  const { status, body, calls } = await run(posts)
  assertEquals(status, 200)
  assertEquals(body, { processed: 1, results: [{ id: 'p1', posted: 'MEDIA1' }] })
  assertEquals(calls.filter(isPublish).length, 1)
  assertEquals([posts[0].status, posts[0].ig_media_id, posts[0].ig_permalink], ['posted', 'MEDIA1', 'https://www.instagram.com/p/X/'])
  assertEquals(posts[1].status, 'scheduled')
})

Deno.test('post taken by another run: skipped', async () => {
  const posts = [planned()]
  // the other run locks the row right after this one has listed it
  const { body, calls } = await run(posts, (c) => {
    if (c.method !== 'GET' || c.url.pathname !== '/rest/v1/posts') return
    posts[0].status = 'publishing'
    return reply([{ id: 'p1' }])
  })
  assertEquals(body.results, [{ id: 'p1', skipped: true }])
  assertEquals(calls.filter(isGraph).length, 0)
  assertEquals(posts[0].status, 'publishing')
})

Deno.test('publish fails: the post becomes failed with the reason', async () => {
  const posts = [planned()]
  const { calls } = await run(posts, (c) => isStatus(c) ? reply({ status_code: 'IN_PROGRESS' }) : undefined)
  assertEquals(calls.filter(isPublish).length, 0)
  assertEquals(posts[0].status, 'failed')
  assertStringIncludes(String(posts[0].schedule_error), 'Postimi nuk u publikua')
})

Deno.test('media_publish refused by Instagram: failed with its message', async () => {
  const posts = [planned()]
  await run(posts, (c) => isPublish(c) ? reply({ error: { message: 'Limit reached' } }, 400) : undefined)
  assertEquals([posts[0].status, posts[0].schedule_error], ['failed', 'Limit reached'])
})

Deno.test('connection lost during media_publish: stays publishing, not retried, then the stuck check warns the user', async () => {
  const posts = [planned()]
  const { body, calls } = await run(posts, (c) => { if (isPublish(c)) throw new TypeError('connection reset') })
  assertEquals(body.results, [{ id: 'p1', unknown: true }])
  assertEquals(calls.filter(isPublish).length, 1)
  assertEquals(posts[0].status, 'publishing')
  assertEquals((await run(posts)).calls.filter(isPublish).length, 0)
  assertEquals(posts[0].status, 'publishing')
  posts[0].updated_at = ago(16)
  assertEquals((await run(posts)).calls.filter(isPublish).length, 0)
  assertEquals(posts[0].status, 'failed')
  assertStringIncludes(String(posts[0].schedule_error), 'Kontrollo Instagramin')
})

const oldPosted = () => Array.from({ length: 20 }, (_, i) => planned({ id: `old${i}`, status: 'posted', updated_at: ago(100 + i) }))
const isPrune = (c: Call) => c.method === 'DELETE' && c.url.pathname === '/storage/v1/object/posts'

Deno.test('room is freed before the row becomes posted (migration 014)', async () => {
  const { calls } = await run([planned(), ...oldPosted()])
  const prune = calls.findIndex(isPrune), saved = calls.findIndex((c) => patches(c) === 'posted')
  assertEquals(prune > calls.findIndex(isPublish) && prune < saved, true)
})

Deno.test('cleanup of old posts fails after publishing: posted, never failed', async () => {
  const posts = [planned(), ...oldPosted()]
  // an answer that is not a list makes prunePosted throw
  const { body, calls } = await run(posts, (c) => c.method === 'GET' && c.url.searchParams.get('status') === 'eq.posted' ? reply({ broken: true }) : undefined)
  assertEquals(body.results, [{ id: 'p1', posted: 'MEDIA1' }])
  assertEquals(posts[0].status, 'posted')
  // no request ever marked this row 'failed' (the stuck check's own update has no id filter)
  assertEquals(calls.filter((c) => patches(c) === 'failed' && c.url.searchParams.has('id')).length, 0)
})

const saveFails: Record<string, () => Response> = {
  'returned error': () => reply({ message: 'db down', code: 'XX000' }, 500),
  'network error': () => { throw new TypeError('network down') },
}
for (const [name, answer] of Object.entries(saveFails)) {
  Deno.test(`published but not saved (${name}): stays publishing, then the stuck check warns the user`, async () => {
    const posts = [planned()]
    const { body, calls } = await run(posts, (c) => patches(c) === 'posted' ? answer() : undefined)
    assertEquals(body.results, [{ id: 'p1', posted: 'MEDIA1', saved: false }])
    assertEquals(calls.filter(isPublish).length, 1)
    assertEquals(posts[0].status, 'publishing')
    posts[0].updated_at = ago(16)
    const next = await run(posts)
    assertEquals(next.calls.filter(isPublish).length, 0)
    assertEquals(posts[0].status, 'failed')
    assertStringIncludes(String(posts[0].schedule_error), 'Kontrollo Instagramin')
  })
}
