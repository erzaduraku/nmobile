import { supabase } from '@/lib/supabase/client.js'
import { reportError } from '@/lib/errors.js'

// Calls an Edge Function and returns its JSON. On a non-2xx answer supabase-js only says
// "Edge Function returned a non-2xx status code"; the real reason is in the response body
// (error.context is the Response), so it is read and turned into a clear Albanian message.
export async function invokeFn(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (!error && !data?.error) return data
  let j = data || null, status = 0
  if (error?.context && typeof error.context.json === 'function') {
    status = error.context.status || 0
    try { j = await error.context.clone().json() } catch { try { j = { error: await error.context.text() } } catch (e2) { reportError(e2, 'invokeFn.body') } }
  }
  const e = new Error(friendlyError(j, status, error?.message))
  e.status = status; e.body = j; e.code = j?.code
  throw e
}
export function friendlyError(j, status, fallback) {
  const raw = [j?.error, j?.details?.error_message, j?.details?.error?.message, j?.details?.message].filter(Boolean).join(' ')
  if (j?.code === 'scope' || /invalid[_ ]scope|scope/i.test(raw)) return 'Instagrami nuk e pranoi lejen për statistikat (instagram_business_manage_insights). Shtoje lejen te aplikacioni në Meta dhe provo sërish.'
  if (/redirect_uri/i.test(raw)) return 'Adresa e kthimit (redirect URI) nuk përputhet me atë të regjistruar në Meta.'
  if (/code has been used|authorization code|verification code|expired/i.test(raw)) return 'Kodi i lidhjes me Instagramin skadoi ose u përdor tashmë. Provo ta lidhësh sërish.'
  if (/not connected/i.test(raw)) return 'Instagrami nuk është i lidhur.'
  if (status === 401 || /not logged in|jwt/i.test(raw)) return 'Seanca ka skaduar. Dil dhe hyr sërish.'
  if (raw) return raw.length > 160 ? raw.slice(0, 157) + '…' : raw
  if (status >= 500) return 'Gabim në server. Provo sërish pas pak.'
  return fallback && !/non-2xx/i.test(fallback) ? fallback : 'Diçka shkoi keq. Provo sërish.'
}
