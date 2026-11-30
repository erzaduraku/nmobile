// Instagram login for the CURRENT user, in two calls:
//   { action: 'start' }          -> { state }  one-time state, stored hashed, bound to this user, 10 min
//   { code, state }              -> exchanges the code for a long-lived token and stores it
// The state is verified HERE (not only in the browser): it must exist, belong to the caller, be
// unexpired, and it is deleted on use, so a code can never be attached to another user's login (CSRF).
// The redirect URI is the server's INSTAGRAM_REDIRECT_URI, never a value from the request.
import { admin, cors, fetchT, GRAPH, json, userFrom } from '../_shared/common.ts'

const STATE_TTL_MS = 10 * 60e3
const STATE_RE = /^[A-Za-z0-9_-]{32,128}$/
const CODE_RE = /^[A-Za-z0-9_\-.]{8,2048}$/

export async function hashState(state: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}
function newState() {
  const b = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export const handler = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const user = await userFrom(req)
    if (!user) return json({ error: 'Not logged in' }, 401)
    const body = await req.json().catch(() => ({}))
    const db = admin()

    if (body?.action === 'start') {
      const state = newState()
      await db.from('instagram_oauth_states').delete().lt('expires_at', new Date().toISOString())
      const { error } = await db.from('instagram_oauth_states').insert({
        state_hash: await hashState(state),
        user_id: user.id,
        expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
      })
      if (error) {
        console.error('instagram-oauth state save failed', error.code)
        return json({ error: 'Internal server error' }, 500)
      }
      return json({ state })
    }

    // Instagram may append '#_' to the redirect
    const code = String(body?.code ?? '').replace(/#_$/, '')
    const state = String(body?.state ?? '').replace(/#_$/, '')
    if (!CODE_RE.test(code)) return json({ error: 'Invalid code', code: 'exchange' }, 400)
    if (!STATE_RE.test(state)) return json({ error: 'Invalid state', code: 'state' }, 400)
    // one-time use: delete and return in one statement; only this user's unexpired state matches
    const { data: used } = await db
      .from('instagram_oauth_states')
      .delete()
      .eq('state_hash', await hashState(state))
      .eq('user_id', user.id)
      .gt('expires_at', new Date().toISOString())
      .select('state_hash')
      .maybeSingle()
    if (!used) return json({ error: 'Invalid or expired state', code: 'state' }, 400)

    const redirect = Deno.env.get('INSTAGRAM_REDIRECT_URI')
    if (!redirect || !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(redirect)) {
      console.error('instagram-oauth INSTAGRAM_REDIRECT_URI is missing or not https')
      return json({ error: 'Internal server error' }, 500)
    }
    // 1) code -> short-lived token
    const form = new URLSearchParams({
      client_id: Deno.env.get('INSTAGRAM_APP_ID')!,
      client_secret: Deno.env.get('INSTAGRAM_APP_SECRET')!,
      grant_type: 'authorization_code',
      redirect_uri: redirect,
      code,
    })
    const r1 = await fetchT('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      body: form,
    })
    const s = await r1.json()
    if (!r1.ok || !s.access_token) {
      const msg = String(s.error_message || s.error?.message || 'Code exchange failed')
      console.error('instagram-oauth code exchange failed', r1.status, msg)
      return json(
        {
          error: msg,
          code: /scope|permission/i.test(msg)
            ? 'scope'
            : /redirect_uri/i.test(msg)
              ? 'redirect'
              : 'exchange',
          details: { error_type: s.error_type, error_message: msg },
        },
        400,
      )
    }
    // 2) short-lived -> long-lived (~60 days)
    const r2 = await fetchT(
      `https://graph.instagram.com/access_token?${new URLSearchParams({
        grant_type: 'ig_exchange_token',
        client_secret: Deno.env.get('INSTAGRAM_APP_SECRET') ?? '',
        access_token: s.access_token,
      })}`,
    )
    const l = await r2.json()
    if (!r2.ok || !l.access_token) {
      console.error('instagram-oauth long-lived exchange failed', r2.status, l.error?.message)
      return json(
        {
          error: 'Long-lived token exchange failed: ' + (l.error?.message || r2.status),
          code: 'exchange',
        },
        400,
      )
    }
    // 3) account info
    const r3 = await fetchT(
      `${GRAPH}/me?fields=user_id,username&access_token=${encodeURIComponent(l.access_token)}`,
    )
    const me = await r3.json()
    if (!r3.ok) {
      console.error('instagram-oauth /me failed', r3.status, me.error?.message)
      return json(
        { error: 'Could not read account: ' + (me.error?.message || r3.status), code: 'account' },
        400,
      )
    }
    // granted permissions (comma list), so the app knows e.g. whether statistics are allowed (migration 010)
    const granted = s.permissions ?? s.data?.[0]?.permissions
    const scopes = Array.isArray(granted)
      ? granted.join(',')
      : typeof granted === 'string'
        ? granted
        : null
    const { error } = await db.from('instagram_accounts').upsert({
      user_id: user.id,
      ig_user_id: String(me.user_id ?? s.user_id),
      username: me.username,
      access_token: l.access_token,
      scopes,
      token_expires_at: new Date(Date.now() + l.expires_in * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    if (error) {
      console.error('instagram-oauth save failed', error.code)
      return json({ error: 'Internal server error' }, 500)
    }
    // scopes == null: Instagram did not report the granted permissions (unknown, treated as ok)
    return json({
      username: me.username,
      scopes,
      missingInsights: scopes != null && !scopes.includes('instagram_business_manage_insights'),
    })
  } catch (e) {
    console.error('instagram-oauth', e)
    return json({ error: 'Internal server error' }, 500)
  }
}
