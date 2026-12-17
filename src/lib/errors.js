// Central error reporting: always console.error, plus Sentry when VITE_SENTRY_DSN is set.
// No PII is sent: no user, request or breadcrumbs, and e-mail addresses are masked in messages.
// Captions, photos and other post content are never attached.
const DSN = import.meta.env?.VITE_SENTRY_DSN
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g

let sentry = null
const load = () =>
  sentry ||
  (sentry = import('@sentry/react').then((S) => {
    S.init({
      dsn: DSN,
      sendDefaultPii: false,
      // our own window listeners below report global errors; breadcrumbs may contain console output
      integrations: (defaults) => defaults.filter((i) => i.name !== 'GlobalHandlers' && i.name !== 'Breadcrumbs'),
      beforeSend(ev) {
        delete ev.user
        delete ev.request
        delete ev.breadcrumbs
        for (const x of ev.exception?.values || []) if (x.value) x.value = x.value.replace(EMAIL, '[email]')
        if (ev.message) ev.message = ev.message.replace(EMAIL, '[email]')
        return ev
      },
    })
    return S
  }))

export function reportError(err, context = '') {
  console.error(context ? `[${context}]` : '[error]', err)
  if (!DSN) return
  load()
    .then((S) =>
      S.withScope((scope) => {
        scope.setTag('context', context)
        S.captureException(err instanceof Error ? err : new Error(String(err)))
      })
    )
    .catch(() => {
      /* reporting must never throw */
    })
}

let installed = false
export function installGlobalErrorHandlers() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('error', (e) => reportError(e.error || e.message, 'window.error'))
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'unhandledrejection'))
}
