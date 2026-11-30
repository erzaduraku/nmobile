// instagram-media: login, a missing connection, and a mocked feed that only updates the caller.
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { handler as media } from '../instagram-media/handler.ts'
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

test('media rejects a request without a logged-in user', async () => {
  assertEquals((await media(post({}))).status, 401)
})

test('media rejects the public anon key used as a user token', async () => {
  assertEquals((await media(post({}, { token: ANON_KEY }))).status, 401)
})

test('media reports that Instagram is not connected', async () => {
  const a = await newUser()
  const res = await media(post({}, { token: a.token }))
  assertEquals(res.status, 200)
  assertEquals((await res.json()).code, 'not_connected')
})

test('media lists the caller feed and marks only the caller rows deleted', async () => {
  const a = await newUser(),
    b = await newUser()
  await connectInstagram(a.id)
  const own = await postWithImage(a.id, { status: 'posted', ig_media_id: 'media-own' })
  const gone = await postWithImage(a.id, { status: 'posted', ig_media_id: 'media-gone' })
  const other = await postWithImage(b.id, { status: 'posted', ig_media_id: 'media-gone' })
  const ext = mockExternal((url) => {
    if (url.hostname !== 'graph.instagram.com') return undefined
    if (url.pathname.endsWith('/me/media'))
      return json({
        data: [
          {
            id: 'media-own',
            caption: 'Hi',
            timestamp: '2026-10-17T21:40:00+0000',
            media_type: 'IMAGE',
          },
        ],
      })
    if (url.pathname.endsWith('/me/stories')) return json({ data: [] })
    if (url.pathname.endsWith('/media-gone'))
      return json({ error: { code: 100, message: 'does not exist' } })
    return undefined
  })
  try {
    const res = await media(post({ known: ['media-own', 'media-gone'] }, { token: a.token }))
    assertEquals(res.status, 200)
    const body = await res.json()
    assertEquals(body.account.username, 'test_shop')
    assertEquals(
      body.media.map((m: { id: string }) => m.id),
      ['media-own'],
    )
    assert(body.deleted.includes('media-gone'), 'a missing media id is reported')
    assert((await getPost(gone.id))?.ig_deleted_at, 'the caller row is hidden')
    assertEquals((await getPost(own.id))?.ig_deleted_at, null)
    assertEquals(
      (await getPost(other.id))?.ig_deleted_at,
      null,
      'another user row with the same media id is left alone',
    )
  } finally {
    ext.restore()
  }
})
