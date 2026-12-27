import { expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/client.js', () => ({ supabase: { functions: { invoke } } }))
vi.mock('@/lib/errors.js', () => ({ reportError: vi.fn() }))

import { invokeFn } from './functions.js'

const answer = (body, status) =>
  invoke.mockResolvedValue({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: new Response(JSON.stringify(body), { status }) } })

// same text as in supabase/functions/_shared/publish.ts (UnknownResultError)
it('shows the "result unknown" message of instagram-publish unchanged, with its code', async () => {
  const error = 'Nuk dihet nëse postimi doli. Kontrollo Instagramin para se të postosh sërish.'
  answer({ error, code: 'unknown_result' }, 502)
  await expect(invokeFn('instagram-publish', {})).rejects.toMatchObject({ message: error, code: 'unknown_result', status: 502 })
})

it('shows a clear Instagram error without the unknown code', async () => {
  answer({ error: 'Limit reached' }, 400)
  const e = await invokeFn('instagram-publish', {}).catch((x) => x)
  expect(e.message).toBe('Limit reached')
  expect(e.code).toBeUndefined()
})
