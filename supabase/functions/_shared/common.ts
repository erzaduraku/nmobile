import { createClient } from 'npm:@supabase/supabase-js@2'

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
export const GRAPH = 'https://graph.instagram.com/v21.0'
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
export const admin = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

// Returns the logged-in Supabase user from the request's JWT, or null.
export async function userFrom(req: Request) {
  const jwt = (req.headers.get('Authorization') || '').replace('Bearer ', '')
  if (!jwt) return null
  const { data } = await admin().auth.getUser(jwt)
  return data.user ?? null
}

// fetch with a timeout, so a hanging external API cannot hold a function until it is killed.
export function fetchT(url: string, init: RequestInit = {}, ms = 15000) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ms) })
}

// The stored Instagram token is expired or revoked: the user must reconnect.
export class TokenError extends Error {}

// Refreshes a long-lived token if it expires within 10 days. Returns the usable token.
// A failed refresh keeps the old token while it is still valid; an expired token that cannot be
// refreshed throws TokenError. The token is never logged.
export async function freshToken(row: {
  user_id: string
  access_token: string
  token_expires_at: string | null
}) {
  const exp = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0
  if (exp - Date.now() > 10 * 864e5) return row.access_token
  let j: { access_token?: string; expires_in?: number } = {}
  let ok = false
  try {
    const r = await fetchT(
      `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(row.access_token)}`,
    )
    j = await r.json().catch(() => ({}))
    ok = r.ok && Boolean(j.access_token)
    if (!ok) console.error('instagram token refresh failed', r.status)
  } catch (e) {
    console.error('instagram token refresh failed', (e as Error)?.name)
  }
  if (!ok) {
    if (exp && exp <= Date.now())
      throw new TokenError('Lidhja me Instagramin ka skaduar. Lidhe sërish Instagramin.')
    return row.access_token
  }
  await admin()
    .from('instagram_accounts')
    .update({
      access_token: j.access_token,
      token_expires_at: new Date(Date.now() + Number(j.expires_in || 0) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', row.user_id)
  return j.access_token as string
}
