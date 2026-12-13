// instagram-scheduler: secret check, publishing due rows, leaving future rows, recovering interrupted rows.
// Needs SCHEDULER_SECRET (the Vault secret from migration 015); see supabase/functions/tests/README.md.
import { assertEquals } from 'jsr:@std/assert@1'
import postgres from 'npm:postgres'
import { handler } from '../instagram-scheduler/handler.ts'
import {
  connectInstagram,
  getPost,
  instagramOk,
  mockExternal,
  newUser,
  post,
  postWithImage,
  service,
  test,
} from './helpers.ts'

// CI sets SCHEDULER_SECRET. Locally, read it from the local Vault over the normal database URL.
let SECRET = Deno.env.get('SCHEDULER_SECRET') ?? ''
async function secret() {
  if (SECRET) return SECRET
  const url = Deno.env.get('DB_URL') || Deno.env.get('SUPABASE_DB_URL') || ''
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
    assertEquals(ig.calls.length, 0)
  } finally {
    ig.restore()
  }
})
