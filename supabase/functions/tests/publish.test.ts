import { assertEquals, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1'
import { isPermalink, isPublish, isStatus, isTempCleanup, reply, type Route, TOKEN, withBackend } from './helpers.ts'

const { publishImage, PublishError, UnknownResultError } = await import('../_shared/publish.ts')
const publish = () => publishImage('IG1', TOKEN, 'user1', new Uint8Array([0xff, 0xd8, 0xff]), 'Përshkrimi')
const LINK = 'https://www.instagram.com/p/X/'

// Runs a publish that must fail; returns the error and the requests
const failing = async (route: Route) => {
  const r = await withBackend({ route }, () => assertRejects(publish, PublishError))
  return { error: r.result, calls: r.calls, waits: r.waits }
}

Deno.test('FINISHED: published exactly once, temporary photo removed', async () => {
  const { result, calls } = await withBackend({}, publish)
  assertEquals(result, { id: 'MEDIA1', permalink: LINK })
  assertEquals(calls.filter(isPublish).length, 1)
  assertStringIncludes(calls.find(isPublish)!.body, 'creation_id=CONTAINER1')
  assertEquals(calls.filter(isTempCleanup).length, 1)
})

Deno.test('IN_PROGRESS first, then FINISHED: waits and publishes once', async () => {
  let n = 0
  const { calls } = await withBackend({ route: (c) => isStatus(c) && ++n < 3 ? reply({ status_code: 'IN_PROGRESS' }) : undefined }, publish)
  assertEquals(calls.filter(isStatus).length, 3)
  assertEquals(calls.filter(isPublish).length, 1)
})

for (const status_code of ['ERROR', 'EXPIRED']) {
  Deno.test(`${status_code}: media_publish is not called`, async () => {
    const { calls } = await failing((c) => isStatus(c) ? reply({ status_code }) : undefined)
    assertEquals(calls.filter(isPublish).length, 0)
    assertEquals(calls.filter(isTempCleanup).length, 1)
  })
}

Deno.test('never FINISHED: gives up after 20 checks 2 s apart, media_publish is not called', async () => {
  const { error, calls, waits } = await failing((c) => isStatus(c) ? reply({ status_code: 'IN_PROGRESS' }) : undefined)
  assertStringIncludes(error.message, 'Postimi nuk u publikua')
  assertEquals(calls.filter(isStatus).length, 20)
  assertEquals(waits.filter((ms) => ms === 2000).length, 20)
  assertEquals(calls.filter(isPublish).length, 0)
  assertEquals(calls.filter(isTempCleanup).length, 1)
})

const unknownAnswers: Record<string, () => Response> = {
  'connection lost': () => { throw new TypeError('connection reset') },
  'answer is not JSON': () => new Response('<html>', { status: 502 }),
  'answer without id or error': () => reply({}),
}
for (const [name, answer] of Object.entries(unknownAnswers)) {
  Deno.test(`media_publish, ${name}: result unknown, sent only once`, async () => {
    const { error, calls } = await failing((c) => isPublish(c) ? answer() : undefined)
    assertEquals(error instanceof UnknownResultError, true)
    assertEquals(calls.filter(isPublish).length, 1)
  })
}

Deno.test('media_publish refused by Instagram: a clear failure with its message', async () => {
  const { error } = await failing((c) => isPublish(c) ? reply({ error: { message: 'Limit reached' } }, 400) : undefined)
  assertEquals([error instanceof UnknownResultError, error.message], [false, 'Limit reached'])
})

const brokenLinks: Record<string, () => Response> = {
  'network error': () => { throw new TypeError('network down') },
  'answer is not JSON': () => new Response('<html>', { status: 502 }),
  'Instagram error': () => reply({ error: { message: 'nope' } }, 400),
}
for (const [name, answer] of Object.entries(brokenLinks)) {
  Deno.test(`permalink fails (${name}): still a success, permalink null`, async () => {
    const { result, calls } = await withBackend({ route: (c) => isPermalink(c) ? answer() : undefined }, publish)
    assertEquals(result, { id: 'MEDIA1', permalink: null })
    assertEquals(calls.filter(isPublish).length, 1)
  })
}

Deno.test('permalink fails once: the retry finds it', async () => {
  let n = 0
  const { result } = await withBackend({ route: (c) => { if (isPermalink(c) && !n++) throw new TypeError('network down') } }, publish)
  assertEquals(result, { id: 'MEDIA1', permalink: LINK })
})

const brokenCleanup: Record<string, () => Response> = {
  'network error': () => { throw new TypeError('network down') },
  'storage error': () => reply({ message: 'storage down' }, 500),
}
for (const [name, answer] of Object.entries(brokenCleanup)) {
  Deno.test(`ig-temp cleanup fails (${name}): still a success`, async () => {
    const { result, calls } = await withBackend({ route: (c) => isTempCleanup(c) ? answer() : undefined }, publish)
    assertEquals(result, { id: 'MEDIA1', permalink: LINK })
    assertEquals(calls.filter(isTempCleanup).length > 0, true)
  })
}
