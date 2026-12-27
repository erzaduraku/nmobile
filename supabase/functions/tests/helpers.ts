// Shared test helpers: fake environment, fake Supabase + Instagram behind globalThis.fetch.
// The tests run without --allow-net, so a real request is impossible; an unknown URL also fails the test here.
export const SUPABASE = 'http://supabase.test'
export const TOKEN = 'SECRET-LONG-TOKEN'
export const SCHEDULER_SECRET = 'scheduler-secret'

for (const [k, v] of Object.entries({
  ALLOWED_ORIGIN: '*',
  SUPABASE_URL: SUPABASE,
  SUPABASE_SERVICE_ROLE_KEY: 'service-role',
  INSTAGRAM_APP_ID: 'app-id',
  INSTAGRAM_APP_SECRET: 'app-secret',
  INSTAGRAM_REDIRECT_URI: 'https://app.test/',
})) Deno.env.set(k, v)

export type Call = { method: string; url: URL; body: string }
// Answers a request, or returns undefined to let the default answer below be used.
export type Route = (c: Call) => Response | undefined | void
export type Row = Record<string, unknown>

export const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
export const isGraph = (c: Call) => c.url.hostname === 'graph.instagram.com'
export const isPublish = (c: Call) => isGraph(c) && c.url.pathname.endsWith('/media_publish')
export const isPermalink = (c: Call) => isGraph(c) && c.url.searchParams.get('fields') === 'permalink'
export const isStatus = (c: Call) => isGraph(c) && c.url.searchParams.get('fields') === 'status_code'
export const isTempCleanup = (c: Call) => c.method === 'DELETE' && c.url.pathname === '/storage/v1/object/ig-temp'

// Default answers: everything works. `posts` is the content of public.posts.
function defaults(c: Call, accept: string, posts: Row[]): Response | undefined {
  const { method, url } = c, p = url.pathname, q = url.searchParams
  if (isGraph(c)) {
    if (isPublish(c)) return reply({ id: 'MEDIA1' })
    if (method === 'POST' && p.endsWith('/media')) return reply({ id: 'CONTAINER1' })
    if (isStatus(c)) return reply({ status_code: 'FINISHED' })
    if (isPermalink(c)) return reply({ permalink: 'https://www.instagram.com/p/X/' })
  }
  if (url.origin !== SUPABASE) return
  if (p === '/rest/v1/rpc/check_scheduler_secret') return reply(JSON.parse(c.body).s === SCHEDULER_SECRET)
  if (p === '/rest/v1/instagram_accounts' && method === 'GET') {
    return reply([{ user_id: 'user1', ig_user_id: 'IG1', access_token: TOKEN, token_expires_at: new Date(Date.now() + 50 * 864e5).toISOString() }])
  }
  if (p === '/rest/v1/posts') {
    const ops: Record<string, (a: string, b: string) => boolean> = { eq: (a, b) => a === b, neq: (a, b) => a !== b, lt: (a, b) => a < b, lte: (a, b) => a <= b, in: (a, b) => b.slice(1, -1).split(',').includes(a) }
    const hit = posts.filter((r) => [...q].every(([col, f]) => {
      const m = /^(eq|neq|lt|lte|in)\.(.*)$/.exec(f)
      return ['select', 'order', 'limit'].includes(col) || (!!m && ops[m[1]](String(r[col]), m[2]))
    }))
    if (method === 'PATCH') hit.forEach((r) => Object.assign(r, JSON.parse(c.body)))
    if (method === 'DELETE') hit.forEach((r) => posts.splice(posts.indexOf(r), 1))
    // maybeSingle() on an update asks for one object; PostgREST answers 406 when there is no row
    if (accept.includes('vnd.pgrst.object')) return hit.length ? reply(hit[0]) : reply({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'no rows' }, 406)
    return reply(hit)
  }
  if (p.startsWith('/storage/v1/object/')) {
    if (method === 'GET') return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'Content-Type': 'image/jpeg' } })
    if (method === 'POST') return reply({ Id: '1', Key: p.replace('/storage/v1/object/', '') })
    if (method === 'DELETE') return reply([])
  }
}

// Runs fn with the fake backend and without real waiting. Returns fn's result, the requests and the waits (ms) asked for.
export async function withBackend<T>(opts: { posts?: Row[]; route?: Route }, fn: () => Promise<T>) {
  const calls: Call[] = [], waits: number[] = [], unknown: string[] = []
  const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, error: console.error }
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init)
    const c = { method: req.method, url: new URL(req.url), body: await req.text() }
    calls.push(c)
    const res = opts.route?.(c) || defaults(c, req.headers.get('Accept') || '', opts.posts || [])
    if (res) return res
    unknown.push(`${c.method} ${c.url}`)
    throw new Error('Unexpected request')
  }
  // deno-lint-ignore no-explicit-any
  globalThis.setTimeout = ((f: (...a: any[]) => void, ms = 0, ...a: any[]) => { waits.push(ms); return real.setTimeout(f, 0, ...a) }) as typeof setTimeout
  console.error = () => {} // the failures simulated here are logged on purpose
  try {
    const result = await fn()
    if (unknown.length) throw new Error('Requests without a fake answer: ' + unknown.join(', '))
    return { result, calls, waits }
  } finally {
    globalThis.fetch = real.fetch
    globalThis.setTimeout = real.setTimeout
    console.error = real.error
  }
}

// The functions call Deno.serve(handler) when imported: catch the handler instead of opening a server.
export async function loadHandler(load: () => Promise<unknown>) {
  const real = Deno.serve
  let handler: ((req: Request) => Promise<Response>) | undefined
  Object.defineProperty(Deno, 'serve', { configurable: true, writable: true, value: (h: typeof handler) => { handler = h } })
  try { await load() } finally { Object.defineProperty(Deno, 'serve', { configurable: true, writable: true, value: real }) }
  if (!handler) throw new Error('Deno.serve was not called')
  return handler
}
