// instagram-publish: authentication, ownership, server-side result, failure recovery, no duplicates.
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { handler } from '../instagram-publish/handler.ts'
import {
  connectInstagram,
  getPost,
  instagramOk,
  json,
  mockExternal,
  newUser,
  post,
  postWithImage,
  service,
  test,
} from './helpers.ts'

test('rejects a request without a logged-in user', async () => {
  const res = await handler(post({ post_id: crypto.randomUUID() }))
  assertEquals(res.status, 401)
})

test('rejects a missing or malformed post id', async () => {
  const a = await newUser()
  assertEquals((await handler(post({}, { token: a.token }))).status, 400)
  assertEquals((await handler(post({ post_id: 'not-a-uuid' }, { token: a.token }))).status, 400)
})

test("cannot publish another user's post", async () => {
  const owner = await newUser(),
    other = await newUser()
  await connectInstagram(other.id)
  const p = await postWithImage(owner.id)
  const ig = mockExternal(() => undefined)
  try {
    const res = await handler(post({ post_id: p.id }, { token: other.token }))
    assertEquals(res.status, 404)
    assertEquals(ig.calls.length, 0, 'Instagram must not be called')
    assertEquals((await getPost(p.id)).status, 'draft')
  } finally {
    ig.restore()
  }
})

test('publishes a draft and stores the result on the server', async () => {
  const a = await newUser()
  await connectInstagram(a.id)
  const p = await postWithImage(a.id)
  const insta = instagramOk('18000000000000011')
  const ig = mockExternal(insta.route)
  try {
    const res = await handler(post({ post_id: p.id }, { token: a.token }))
    assertEquals(res.status, 200)
    const body = await res.json()
    assertEquals(body.id, '18000000000000011')
    const row = await getPost(p.id)
    assertEquals(row.status, 'posted')
    assertEquals(row.ig_media_id, '18000000000000011')
    assertEquals(row.ig_permalink, 'https://www.instagram.com/p/18000000000000011/')
    // the caption sent to Instagram comes from the stored row
    assert(
      ig.calls.some(
        (c) => c.url.pathname.endsWith('/media') && c.body.includes('caption=Test+caption'),
      ),
    )
    // the temporary public copy is removed after publishing
    const { data: temp } = await service().storage.from('ig-temp').list(a.id)
    assertEquals(temp?.length ?? 0, 0)
  } finally {
    ig.restore()
  }
})

test('a second call returns the stored result and does not publish again', async () => {
  const a = await newUser()
  await connectInstagram(a.id)
  const p = await postWithImage(a.id)
  const insta = instagramOk('18000000000000021')
  const ig = mockExternal(insta.route)
  try {
    assertEquals((await handler(post({ post_id: p.id }, { token: a.token }))).status, 200)
    const again = await handler(post({ post_id: p.id }, { token: a.token }))
    assertEquals(again.status, 200)
    assertEquals((await again.json()).already, true)
    assertEquals(insta.published(), 1)
  } finally {
    ig.restore()
  }
})

test('two parallel calls publish only once', async () => {
  const a = await newUser()
  await connectInstagram(a.id)
  const p = await postWithImage(a.id)
  const insta = instagramOk('18000000000000031')
  const ig = mockExternal(insta.route)
  try {
    const [r1, r2] = await Promise.all(
      [1, 2].map(() => handler(post({ post_id: p.id }, { token: a.token }))),
    )
    assertEquals([r1.status, r2.status].sort(), [200, 409])
    assertEquals(insta.published(), 1)
    assertEquals((await getPost(p.id)).status, 'posted')
  } finally {
    ig.restore()
  }
})

test('a failed publish returns the row to its previous status so it can be retried', async () => {
  const a = await newUser()
  await connectInstagram(a.id)
  const p = await postWithImage(a.id, { status: 'exported' })
  const ig = mockExternal((url, method) => {
    if (
      url.hostname === 'graph.instagram.com' &&
      method === 'POST' &&
      url.pathname.endsWith('/media')
    )
      return json({ error: { message: 'Invalid image' } }, 400)
    return undefined
  })
  try {
    const res = await handler(post({ post_id: p.id }, { token: a.token }))
    assertEquals(res.status, 400)
    const row = await getPost(p.id)
    assertEquals(row.status, 'exported')
    assertEquals(row.ig_media_id, null)
  } finally {
    ig.restore()
  }
})

test('a scheduled post cannot be published manually', async () => {
  const a = await newUser()
  await connectInstagram(a.id)
  const p = await postWithImage(a.id, {
    status: 'scheduled',
    scheduled_at: new Date(Date.now() + 864e5).toISOString(),
  })
  const res = await handler(post({ post_id: p.id }, { token: a.token }))
  assertEquals(res.status, 409)
  assertEquals((await res.json()).code, 'busy')
})

test('without a connected Instagram account the row is left unchanged', async () => {
  const a = await newUser()
  const p = await postWithImage(a.id)
  const res = await handler(post({ post_id: p.id }, { token: a.token }))
  assertEquals(res.status, 400)
  assertEquals((await getPost(p.id)).status, 'draft')
})
