// analyze-post-image: authentication, ownership, input validation, the CDN allow-list,
// feature validation, caching by image hash, and the missing-key / rate-limit answers.
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { handler } from '../analyze-post-image/handler.ts'
import {
  connectInstagram,
  json,
  mockExternal,
  newUser,
  post,
  postWithImage,
  service,
  test,
} from './helpers.ts'

const groqReply = (content: string) => json({ choices: [{ message: { content } }] })

async function withKey<T>(key: string | null, fn: () => Promise<T>) {
  const before = Deno.env.get('GROQ_API_KEY')
  if (key === null) Deno.env.delete('GROQ_API_KEY')
  else Deno.env.set('GROQ_API_KEY', key)
  try {
    return await fn()
  } finally {
    if (before === undefined) Deno.env.delete('GROQ_API_KEY')
    else Deno.env.set('GROQ_API_KEY', before)
  }
}

test('rejects a request without a logged-in user', async () => {
  assertEquals((await handler(post({ post_id: crypto.randomUUID() }))).status, 401)
})

test('rejects missing and malformed ids', async () => {
  const a = await newUser()
  assertEquals((await handler(post({}, { token: a.token }))).status, 400)
  assertEquals((await handler(post({ post_id: 'x' }, { token: a.token }))).status, 404)
  assertEquals(
    (await handler(post({ media_id: '12; drop table' }, { token: a.token }))).status,
    404,
  )
})

test("cannot analyse another user's post", async () => {
  const owner = await newUser(),
    other = await newUser()
  const p = await postWithImage(owner.id)
  assertEquals((await handler(post({ post_id: p.id }, { token: other.token }))).status, 404)
})

test('reports configured: false when no Groq key is set, without calling Groq', async () => {
  const a = await newUser()
  const p = await postWithImage(a.id)
  const ext = mockExternal(() => undefined)
  try {
    const res = await withKey(null, () => handler(post({ post_id: p.id }, { token: a.token })))
    assertEquals(res.status, 200)
    assertEquals((await res.json()).configured, false)
    assertEquals(ext.calls.length, 0)
  } finally {
    ext.restore()
  }
})

test('validates the model output, stores it, links the post, and serves the cache next time', async () => {
  const a = await newUser()
  const p = await postWithImage(a.id)
  const ext = mockExternal((url) =>
    url.hostname === 'api.groq.com'
      ? groqReply(
          JSON.stringify({
            product_category: 'IPHONE',
            contrast: 'extreme',
            price_visible: true,
            price: '899€',
            currency: 'eur',
            confidence_price: 1.7,
            product_area_pct: 42.4,
            dominant_colors: ['#fff', 'red', '#FF0000'],
          }),
        )
      : undefined,
  )
  try {
    const first = await withKey('test-key', () =>
      handler(post({ post_id: p.id }, { token: a.token })),
    )
    assertEquals(first.status, 200)
    const body = await first.json()
    assertEquals(body.cached, false)
    const f = body.analysis.features
    assertEquals(f.product_category, 'iphone', 'enum values are normalised')
    assertEquals(f.contrast, null, 'unknown enum values become null')
    assertEquals(f.currency, 'EUR')
    assertEquals(f.confidence_price, null, 'confidence outside 0..1 becomes null')
    assertEquals(f.product_area_pct, 42)
    assertEquals(
      f.dominant_colors,
      ['#FFFFFF', '#FF0000'],
      'invalid colours are dropped and duplicates removed',
    )

    const { data: links } = await service()
      .from('post_image_analysis_links')
      .select('post_id')
      .eq('analysis_id', body.analysis.id)
    assertEquals(
      links?.map((l) => l.post_id),
      [p.id],
    )

    const second = await withKey('test-key', () =>
      handler(post({ post_id: p.id }, { token: a.token })),
    )
    assertEquals((await second.json()).cached, true)
    assertEquals(
      ext.calls.filter((c) => c.url.hostname === 'api.groq.com').length,
      1,
      'the second request is served from the cache',
    )
  } finally {
    ext.restore()
  }
})

test('the analysis row is readable by its owner only', async () => {
  const a = await newUser(),
    b = await newUser()
  const p = await postWithImage(a.id)
  const ext = mockExternal((url) =>
    url.hostname === 'api.groq.com' ? groqReply('{"product_category":"samsung"}') : undefined,
  )
  try {
    const res = await withKey('test-key', () =>
      handler(post({ post_id: p.id }, { token: a.token })),
    )
    const id = (await res.json()).analysis.id
    assertEquals(
      (await a.client.from('post_image_analyses').select('id').eq('id', id)).data?.length,
      1,
    )
    assertEquals(
      (await b.client.from('post_image_analyses').select('id').eq('id', id)).data?.length,
      0,
    )
  } finally {
    ext.restore()
  }
})

test('a model answer that is not JSON is rejected and nothing is stored', async () => {
  const a = await newUser()
  const p = await postWithImage(a.id)
  const ext = mockExternal((url) =>
    url.hostname === 'api.groq.com' ? groqReply('I cannot see the image.') : undefined,
  )
  try {
    const res = await withKey('test-key', () =>
      handler(post({ post_id: p.id }, { token: a.token })),
    )
    assertEquals(res.status, 502)
    const { data } = await service().from('post_image_analyses').select('id').eq('user_id', a.id)
    assertEquals(data?.length, 0)
  } finally {
    ext.restore()
  }
})

test('a Groq rate limit is passed on as 429', async () => {
  const a = await newUser()
  const p = await postWithImage(a.id)
  const ext = mockExternal((url) =>
    url.hostname === 'api.groq.com' ? json({ error: { message: 'rate limit' } }, 429) : undefined,
  )
  try {
    const res = await withKey('test-key', () =>
      handler(post({ post_id: p.id }, { token: a.token })),
    )
    assertEquals(res.status, 429)
    assertEquals((await res.json()).code, 'rate_limit')
  } finally {
    ext.restore()
  }
})

test('an Instagram image outside the Instagram CDNs is never downloaded', async () => {
  const a = await newUser()
  await connectInstagram(a.id)
  const ext = mockExternal((url) =>
    url.hostname === 'graph.instagram.com'
      ? json({ id: '555', media_type: 'IMAGE', media_url: 'https://evil.example.com/internal.jpg' })
      : undefined,
  )
  try {
    const res = await handler(
      post({ media_id: '555', image_url: 'https://evil.example.com/x.jpg' }, { token: a.token }),
    )
    assertEquals(res.status, 404)
    assert(
      !ext.calls.some((c) => c.url.hostname === 'evil.example.com'),
      'the foreign host must not be fetched',
    )
  } finally {
    ext.restore()
  }
})

test('an Instagram media that does not belong to the account is rejected', async () => {
  const a = await newUser()
  await connectInstagram(a.id)
  const ext = mockExternal((url) =>
    url.hostname === 'graph.instagram.com'
      ? json({ error: { message: 'not found', code: 100 } }, 400)
      : undefined,
  )
  try {
    assertEquals((await handler(post({ media_id: '777' }, { token: a.token }))).status, 404)
  } finally {
    ext.restore()
  }
})
