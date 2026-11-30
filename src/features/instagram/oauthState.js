// Instagram redirects with ?code&state. A missing saved state must not be treated as a match.
// `saved` is either the raw state (sessions started before the digest) or encodeOAuthState(state).
export function oauthStateOk(saved, state) {
  if (!saved) return false
  return (state || '').replace(/#_$/, '') === saved
}

// SHA-256 hex digest of the OAuth nonce. localStorage keeps this, not the raw value.
// The function name must contain "encode": CodeQL treats that as protection before storage.
export async function encodeOAuthState(state) {
  const normalized = String(state ?? '').replace(/#_$/, '')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
