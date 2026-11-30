// Helpers for Edge Function integration tests.
// The tests call each function's real handler against a real local Supabase (supabase start):
// Auth, PostgREST + RLS, Storage and the database are not mocked.
// Only the external services (Instagram Graph API, Groq) are replaced, through mockExternal().
//
// Required environment (from `supabase status -o env`):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// Optional: SCHEDULER_SECRET (the Vault secret from migration 015) for the scheduler tests.
import { createClient } from 'npm:@supabase/supabase-js@2'

export const SB_URL = Deno.env.get('SUPABASE_URL') ?? ''
export const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
export const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
if (!SB_URL || !ANON_KEY || !SERVICE_KEY)
  throw new Error(
    'Set SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (supabase status -o env)',
  )

const opts = { auth: { persistSession: false, autoRefreshToken: false } }
export const service = () => createClient(SB_URL, SERVICE_KEY, opts)

// supabase-js keeps HTTP connections alive between tests, so the resource sanitizers are off.
export function test(name: string, fn: () => Promise<void>) {
  Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false })
}

// A new confirmed user, signed in through the public anon key like the app does.
export async function newUser() {
  const email = `test-${crypto.randomUUID()}@example.com`
  const password = 'test-password-123'
  const created = await service().auth.admin.createUser({ email, password, email_confirm: true })
  if (created.error) throw created.error
  const client = createClient(SB_URL, ANON_KEY, opts)
  const signed = await client.auth.signInWithPassword({ email, password })
  if (signed.error || !signed.data.session) throw signed.error ?? new Error('no session')
  return { id: created.data.user.id, token: signed.data.session.access_token, client }
}

export function post(
  body: unknown,
  init: { token?: string; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers ?? {}),
  }
  if (init.token) headers.Authorization = `Bearer ${init.token}`
  return new Request('http://localhost/function', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Route = (url: URL, method: string, body: string) => Response | Promise<Response> | undefined
// Replaces fetch for every host except the local Supabase. Unknown external calls fail the test.
export function mockExternal(route: Route) {
  const real = globalThis.fetch
  const local = new URL(SB_URL).origin
  const calls: { url: URL; method: string; body: string }[] = []
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.origin === local) return real(input, init)
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    const body =
      typeof init?.body === 'string'
        ? init.body
        : init?.body instanceof URLSearchParams
          ? init.body.toString()
          : ''
    calls.push({ url, method, body })
    const res = await route(url, method, body)
    if (!res) throw new Error(`unexpected external call: ${method} ${url}`)
    return res
  }
  return {
    calls,
    restore: () => {
      globalThis.fetch = real
    },
  }
}

// Smallest valid JPEG header; the functions only move the bytes, they do not decode them.
export const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
])

// Connected Instagram account for a user (token valid for 30 days, so it is not refreshed).
export async function connectInstagram(userId: string, igUserId = '17841400000000000') {
  const { error } = await service()
    .from('instagram_accounts')
    .upsert({
      user_id: userId,
      ig_user_id: igUserId,
      username: 'test_shop',
      access_token: 'test-token',
      token_expires_at: new Date(Date.now() + 30 * 864e5).toISOString(),
      scopes:
        'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_insights',
    })
  if (error) throw error
  return igUserId
}

// A post row with its image in the private 'posts' bucket, created as the server would see it.
export async function postWithImage(userId: string, row: Record<string, unknown> = {}) {
  const id = crypto.randomUUID()
  const image_path = `${userId}/${id}-post.jpg`
  const db = service()
  const up = await db.storage.from('posts').upload(image_path, JPEG, { contentType: 'image/jpeg' })
  if (up.error) throw up.error
  const { error } = await db.from('posts').insert({
    id,
    user_id: userId,
    template: 'hero',
    type: 'post',
    status: 'draft',
    caption: 'Test caption',
    image_path,
    ...row,
  })
  if (error) throw error
  return { id, image_path }
}

export async function getPost(id: string) {
  const { data, error } = await service().from('posts').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

// Instagram Graph API stand-in for a successful publish. Counts media_publish calls.
export function instagramOk(mediaId = '18000000000000001') {
  let published = 0
  const route: Route = (url, method) => {
    if (url.hostname !== 'graph.instagram.com') return undefined
    if (method === 'POST' && url.pathname.endsWith('/media')) return json({ id: 'container-1' })
    if (method === 'GET' && url.pathname.endsWith('/container-1'))
      return json({ status_code: 'FINISHED' })
    if (method === 'POST' && url.pathname.endsWith('/media_publish')) {
      published++
      return json({ id: mediaId })
    }
    if (method === 'GET' && url.pathname.endsWith('/' + mediaId))
      return json({ permalink: `https://www.instagram.com/p/${mediaId}/` })
    return undefined
  }
  return { route, published: () => published }
}
