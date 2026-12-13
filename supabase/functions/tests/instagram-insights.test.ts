// instagram-insights: login, a missing connection, and statistics stored only on the caller row.
import { assertEquals } from 'jsr:@std/assert@1'
import { handler as insights } from '../instagram-insights/handler.ts'
import {
  ANON_KEY,
  connectInstagram,
  getPost,
  json,
  mockExternal,
  newUser,
  post,
  postWithImage,
  test,
} from './helpers.ts'

test('insights rejects a request without a logged-in user', async () => {
  assertEquals((await insights(post({ items: [] }))).status, 401)
})

test('insights rejects the public anon key used as a user token', async () => {
  assertEquals((await insights(post({ items: [] }, { token: ANON_KEY }))).status, 401)
})

test('insights reports that Instagram is not connected', async () => {
  const a = await newUser()
  const res = await insights(post({ items: [] }, { token: a.token }))
  assertEquals(res.status, 400)
  assertEquals((await res.json()).error, 'Instagram not connected')
})

test('insights stores statistics on the caller row only', async () => {
  const a = await newUser(),
    b = await newUser()
  await connectInstagram(a.id)
  const own = await postWithImage(a.id, { status: 'posted', ig_media_id: 'm1' })
  const other = await postWithImage(b.id, { status: 'posted', ig_media_id: 'm1' })
  const ext = mockExternal((url) => {
    if (url.hostname !== 'graph.instagram.com') return undefined
    if (url.pathname.endsWith('/insights'))
      return json({ data: [{ name: 'views', values: [{ value: 10 }] }] })
    return json({
      like_count: 4,
      comments_count: 1,
      media_product_type: 'FEED',
      timestamp: '2026-01-01T00:00:00+0000',
    })
  })
  try {
    const res = await insights(
      post(
        {
          items: [
            { id: own.id, media_id: 'm1' },
            { id: other.id, media_id: 'm1' },
          ],
        },
        { token: a.token },
      ),
    )
    assertEquals(res.status, 200)
    const body = await res.json()
    assertEquals(body.stats[own.id].likes, 4)
    assertEquals(body.stats[own.id].views, 10)
    assertEquals((await getPost(own.id))?.ig_stats?.likes, 4)
    assertEquals((await getPost(other.id))?.ig_stats, null, 'another user row is not updated')
  } finally {
    ext.restore()
  }
})
