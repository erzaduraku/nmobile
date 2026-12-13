// instagram-permalink: login, a missing connection, and a link stored only on the caller row.
import { assertEquals } from 'jsr:@std/assert@1'
import { handler as permalink } from '../instagram-permalink/handler.ts'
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

test('permalink rejects a request without a logged-in user', async () => {
  assertEquals((await permalink(post({ items: [] }))).status, 401)
})

test('permalink rejects the public anon key used as a user token', async () => {
  assertEquals((await permalink(post({ items: [] }, { token: ANON_KEY }))).status, 401)
})

test('permalink reports that Instagram is not connected', async () => {
  const a = await newUser()
  const res = await permalink(post({ items: [] }, { token: a.token }))
  assertEquals(res.status, 400)
  assertEquals((await res.json()).error, 'Instagram not connected')
})

test('permalink stores the link on the caller row only', async () => {
  const a = await newUser(),
    b = await newUser()
  await connectInstagram(a.id, '17841400000000099')
  const own = await postWithImage(a.id, { status: 'posted' })
  const other = await postWithImage(b.id, { status: 'posted' })
  const ext = mockExternal((url) => {
    if (url.hostname !== 'graph.instagram.com') return undefined
    if (url.pathname.endsWith('/m9')) return json({ permalink: 'https://www.instagram.com/p/m9/' })
    return undefined
  })
  try {
    const res = await permalink(
      post(
        {
          items: [
            { id: own.id, media_id: 'm9' },
            { id: other.id, media_id: 'm9' },
          ],
        },
        { token: a.token },
      ),
    )
    assertEquals(res.status, 200)
    const body = await res.json()
    assertEquals(body.links[own.id], 'https://www.instagram.com/p/m9/')
    assertEquals(body.profile, 'https://www.instagram.com/test_shop/')
    assertEquals((await getPost(own.id))?.ig_permalink, 'https://www.instagram.com/p/m9/')
    assertEquals((await getPost(other.id))?.ig_permalink, null, 'another user row is not updated')
  } finally {
    ext.restore()
  }
})
