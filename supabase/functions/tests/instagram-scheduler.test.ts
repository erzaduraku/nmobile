// instagram-scheduler: secret check, publishing due rows, leaving future rows, recovering interrupted rows.
// Needs SCHEDULER_SECRET (the Vault secret from migration 015); see supabase/functions/tests/README.md.
import postgres from 'postgres'
import { handler } from '../instagram-scheduler/handler.ts'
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

type RuntimeGlobals = {
  Deno?: { env?: { get(name: string): string | undefined } }
  process?: { env?: Record<string, string | undefined> }
}
const runtime = globalThis as typeof globalThis & RuntimeGlobals
const env = (name: string) => runtime.process?.env?.[name] ?? runtime.Deno?.env?.get(name)

function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (!Object.is(actual, expected)) {
    const prefix = message ? `${message}: ` : ''
    throw new Error(`${prefix}Expected ${String(expected)}, got ${String(actual)}`)
  }
}

// CI sets SCHEDULER_SECRET. Locally, read it from the local Vault over the normal database URL.
let SECRET = env('SCHEDULER_SECRET') ?? ''
async function secret() {
  if (SECRET) return SECRET
  const url = env('DB_URL') || env('SUPABASE_DB_URL') || ''
  if (!url) throw new Error('SCHEDULER_SECRET is not set')
  const sql = postgres(url, { max: 1 })
  try {
    const rows =
      await sql`select decrypted_secret from vault.decrypted_secrets where name = 'instagram_scheduler_secret'`
    SECRET = String(rows[0]?.decrypted_secret || '')
  } finally {
    await sql.end({ timeout: 1 })
  }
  if (!SECRET) throw new Error('scheduler secret is missing from Vault')
  return SECRET
}
const call = async (value?: string) =>
  handler(post({}, { headers: { 'x-scheduler-secret': value ?? (await secret()) } }))
const minutesAgo = (m: number) => new Date(Date.now() - m * 60e3).toISOString()

test('rejects a call without the scheduler secret', async () => {
  assertEquals((await handler(post({}))).status, 403)
  assertEquals((await call('wrong-secret')).status, 403)
})

test('a logged-in user token is not accepted instead of the secret', async () => {
  const a = await newUser()
  assertEquals((await handler(post({}, { token: a.token }))).status, 403)
})

test('publishes due posts, leaves future posts and recovers interrupted ones', async () => {
  await secret()
  const a = await newUser()
  await connectInstagram(a.id)
  const due = await postWithImage(a.id, { status: 'scheduled', scheduled_at: minutesAgo(1) })
  const future = await postWithImage(a.id, {
    status: 'scheduled',
    scheduled_at: new Date(Date.now() + 864e5).toISOString(),
  })
  const db = service()
  // interrupted runs: one never reached Instagram, one did (it has a media id)
  const stuck = await postWithImage(a.id)
  const done = await postWithImage(a.id)
  await db
    .from('posts')
    .update({ status: 'publishing', updated_at: minutesAgo(30) })
    .eq('id', stuck.id)
  await db
    .from('posts')
    .update({ status: 'publishing', ig_media_id: '18000000000000099', updated_at: minutesAgo(30) })
    .eq('id', done.id)

  const insta = instagramOk('18000000000000041')
  const ig = mockExternal(insta.route)
  try {
    const res = await call()
    assertEquals(res.status, 200)
    const dueRow = await getPost(due.id)
    assertEquals(dueRow.status, 'posted')
    assertEquals(dueRow.ig_media_id, '18000000000000041')
    assertEquals((await getPost(future.id)).status, 'scheduled')
    const stuckRow = await getPost(stuck.id)
    assertEquals(stuckRow.status, 'failed')
    assertEquals(typeof stuckRow.schedule_error, 'string')
    assertEquals((await getPost(done.id)).status, 'posted')
    assertEquals(
      insta.published(),
      1,
      'only the due post is published; the interrupted ones are not retried',
    )

    // a second run finds nothing due and publishes nothing
    await call()
    assertEquals(insta.published(), 1)
  } finally {
    ig.restore()
  }
})

test('a scheduled post without a connected Instagram account is marked failed with a reason', async () => {
  await secret()
  const a = await newUser()
  const due = await postWithImage(a.id, { status: 'scheduled', scheduled_at: minutesAgo(1) })
  const ig = mockExternal(() => undefined)
  try {
    assertEquals((await call()).status, 200)
    const row = await getPost(due.id)
    assertEquals(row.status, 'failed')
    assertEquals(row.schedule_error, 'Instagrami nuk është i lidhur')
    // reconciliation of other tests' rows may issue read-only GETs; nothing may be created or published
    assertEquals(ig.calls.filter((c) => c.method === 'POST').length, 0)
  } finally {
    ig.restore()
  }
})

test('a scheduled publish with an unknown outcome becomes unknown, never failed', async () => {
  await secret()
  const a = await newUser()
  await connectInstagram(a.id)
  const due = await postWithImage(a.id, { status: 'scheduled', scheduled_at: minutesAgo(1) })
  let attempts = 0
  const ig = mockExternal((url, method) => {
    if (url.hostname !== 'graph.instagram.com') return undefined
    if (method === 'POST' && url.pathname.endsWith('/media')) return json({ id: 'container-s1' })
    if (method === 'GET' && url.pathname.endsWith('/container-s1'))
      return json({ status_code: attempts ? 'IN_PROGRESS' : 'FINISHED' })
    if (method === 'POST' && url.pathname.endsWith('/media_publish')) {
      attempts++
      return new Response('upstream error', { status: 502 })
    }
    return undefined
  })
  try {
    await call()
    const row = await getPost(due.id)
    assertEquals(row.status, 'unknown')
    assertEquals(row.ig_container_id, 'container-s1')
    // next run: Instagram still has no clear answer -> stays unknown, no second media_publish
    await call()
    assertEquals((await getPost(due.id)).status, 'unknown')
    assertEquals(attempts, 1)
  } finally {
    ig.restore()
  }
})

test('reconciliation records a publish Instagram completed and never publishes again', async () => {
  await secret()
  const a = await newUser()
  const igUser = await connectInstagram(a.id)
  const p = await postWithImage(a.id, { caption: 'Reconcile me' })
  await service()
    .from('posts')
    .update({
      status: 'unknown',
      ig_container_id: 'container-r1',
      publish_started_at: minutesAgo(3),
      schedule_error: 'unsure',
    })
    .eq('id', p.id)
  const ig = mockExternal((url, method) => {
    if (url.hostname !== 'graph.instagram.com') return undefined
    if (method === 'GET' && url.pathname.endsWith('/container-r1'))
      return json({ status_code: 'PUBLISHED' })
    if (method === 'GET' && url.pathname.endsWith(`/${igUser}/media`))
      return json({
        data: [
          {
            id: '18000000000000777',
            caption: 'Reconcile me',
            timestamp: minutesAgo(2),
            permalink: 'https://www.instagram.com/p/r1/',
          },
          { id: '18000000000000001', caption: 'Older post', timestamp: minutesAgo(600) },
        ],
      })
    return undefined
  })
  try {
    await call()
    const row = await getPost(p.id)
    assertEquals(row.status, 'posted')
    assertEquals(row.ig_media_id, '18000000000000777')
    assertEquals(row.ig_permalink, 'https://www.instagram.com/p/r1/')
    assertEquals(row.schedule_error, null)
    assertEquals(ig.calls.filter((c) => c.url.pathname.endsWith('/media_publish')).length, 0)
  } finally {
    ig.restore()
  }
})

test('reconciliation fails a row whose container Instagram never published', async () => {
  await secret()
  const a = await newUser()
  await connectInstagram(a.id)
  const p = await postWithImage(a.id)
  await service()
    .from('posts')
    .update({ status: 'publishing', ig_container_id: 'container-r2', updated_at: minutesAgo(30) })
    .eq('id', p.id)
  const ig = mockExternal((url, method) =>
    url.hostname === 'graph.instagram.com' &&
    method === 'GET' &&
    url.pathname.endsWith('/container-r2')
      ? json({ status_code: 'FINISHED' })
      : undefined,
  )
  try {
    await call()
    const row = await getPost(p.id)
    assertEquals(row.status, 'failed')
    assertEquals(ig.calls.filter((c) => c.url.pathname.endsWith('/media_publish')).length, 0)
  } finally {
    ig.restore()
  }
})
