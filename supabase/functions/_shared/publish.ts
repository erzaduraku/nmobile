// Shared Instagram publishing flow, used by instagram-publish (manual) and instagram-scheduler (planned posts).
//
// Duplicate-publish safety (migration 022):
// - ig_container_id + publish_started_at are saved BEFORE media_publish is called. A row without a
//   container id therefore never reached media_publish and can safely be retried.
// - media_publish is never retried. If its outcome cannot be confirmed (timeout, network error, 5xx,
//   unreadable answer, or the media id could not be saved) an UncertainPublishError is thrown and the
//   caller marks the row 'unknown'. reconcileRow() later asks Instagram what really happened.
import { admin, fetchT, freshToken, GRAPH, TokenError } from './common.ts'

// Error with the HTTP status and Instagram details the manual endpoint returns to the app.
export class PublishError extends Error {
  constructor(
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message)
  }
}
// media_publish may have succeeded; the post must NOT be published again automatically.
export class UncertainPublishError extends PublishError {
  readonly uncertain = true
  constructor(message = UNCERTAIN_MSG) {
    super(message, 502)
  }
}
export const UNCERTAIN_MSG =
  'Nuk u konfirmua nëse Instagrami e publikoi postimin. Po e verifikojmë automatikisht; mos e posto sërish.'

const nowIso = () => new Date().toISOString()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const FILE_COLS = ['image_path', 'photo_path', 'photo2_path', 'photo_orig_path']

type Db = ReturnType<typeof admin>
export type PostRow = {
  id: string
  user_id: string
  image_path: string | null
  caption: string | null
  type: string | null
}

// A storage path must sit inside the owner's folder (same rule as migration 017).
export function ownsPath(userId: string, path: string | null) {
  if (!userId || !path || path.includes('..') || path.includes('\\')) return false
  const folder = path.split('/')[0]
  return folder === userId && path.length > folder.length + 1
}

// Calls that are safe to repeat (reads, container creation) are retried on network errors,
// 429 and 5xx with exponential backoff + jitter. Never used for media_publish.
export async function retrying(fn: () => Promise<Response>, attempts = 3, baseMs = 800) {
  let last: unknown
  for (let i = 0; i < attempts; i++) {
    if (i) await sleep(baseMs * 2 ** (i - 1) + Math.random() * baseMs)
    try {
      const r = await fn()
      if (r.status !== 429 && r.status < 500) return r
      last = r
      if (i === attempts - 1) return r
    } catch (e) {
      last = e
    }
  }
  throw last instanceof Error ? last : new PublishError('Instagrami nuk u përgjigj', 503)
}
const readJson = (r: Response) => r.json().catch(() => ({}))

// Keeps room for one more posted row: removes the oldest posted rows (files first, then rows).
// Which rows is decided by the database (posts_over_limit, migration 020), like in the app and the triggers.
export async function prunePosted(db: Db, uid: string, keepId: string) {
  const { data, error } = await db.rpc('posts_over_limit', {
    p_status: 'posted',
    p_keep: keepId,
    p_user: uid,
  })
  if (error) throw error
  const old = (data || []) as Record<string, string | null>[]
  if (!old.length) return
  const files = old.flatMap((r) => FILE_COLS.map((c) => r[c]).filter(Boolean)) as string[]
  if (files.length) await db.storage.from('posts').remove(files)
  await db
    .from('posts')
    .delete()
    .in(
      'id',
      old.map((r) => r.id as string),
    )
}

// Stores the Instagram media id on the row. Retried, because a row without it could be published twice.
async function saveMediaId(db: Db, postId: string, mediaId: string) {
  for (let i = 0; i < 3; i++) {
    const { error } = await db
      .from('posts')
      .update({
        status: 'posted',
        ig_media_id: mediaId,
        schedule_error: null,
        updated_at: nowIso(),
      })
      .eq('id', postId)
    if (!error) return
    console.error('saving ig_media_id failed', postId, mediaId, error.message)
    await sleep(500 * (i + 1))
  }
  // Instagram has the post; reconciliation (container status PUBLISHED) will record it.
  throw new UncertainPublishError(
    `Instagrami e pranoi postimin (${mediaId}), por ruajtja dështoi. Mos e posto sërish.`,
  )
}

// Saves the container id before media_publish. If this fails nothing was published, so it is a plain error.
async function saveContainer(db: Db, postId: string, containerId: string) {
  const { data, error } = await db
    .from('posts')
    .update({ ig_container_id: containerId, publish_started_at: nowIso(), updated_at: nowIso() })
    .eq('id', postId)
    .eq('status', 'publishing')
    .select('id')
    .maybeSingle()
  if (error || !data)
    throw new PublishError('Postimi nuk u përgatit për publikim. Provo sërish.', 500)
}

async function accountToken(db: Db, userId: string) {
  const { data: acc } = await db
    .from('instagram_accounts')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()
  if (!acc) throw new PublishError('Instagrami nuk është i lidhur', 400)
  try {
    return { acc, token: await freshToken(acc) }
  } catch (e) {
    if (e instanceof TokenError) throw new PublishError(e.message, 401, { code: 'reconnect' })
    throw e
  }
}

// Publishes a post row that the caller has already locked (status 'publishing').
// The image is read from the private 'posts' bucket, never from the request.
// ig_media_id and status 'posted' are saved as soon as Instagram returns the media id, before the
// permalink lookup and the cleanup, so a later failure can never lead to a second publish.
export async function publishPostRow(db: Db, row: PostRow) {
  if (!row.image_path) throw new PublishError('Mungon fotoja e postimit', 400)
  if (!ownsPath(row.user_id, row.image_path))
    throw new PublishError('Fotoja nuk i përket këtij postimi', 400)
  const { acc, token } = await accountToken(db, row.user_id)
  const file = await db.storage.from('posts').download(row.image_path)
  if (file.error || !file.data) throw new PublishError('Fotoja nuk u gjet në server', 400)
  const bytes = new Uint8Array(await file.data.arrayBuffer())
  const r = await publishImage(
    acc.ig_user_id,
    token,
    row.user_id,
    bytes,
    row.caption || '',
    row.type || 'post',
    (mediaId) => saveMediaId(db, row.id, mediaId),
    (containerId) => saveContainer(db, row.id, containerId),
  )
  if (r.permalink) await db.from('posts').update({ ig_permalink: r.permalink }).eq('id', row.id)
  await prunePosted(db, row.user_id, row.id).catch((e) => console.error('prunePosted', e))
  return r
}

// Publishes JPEG bytes to an Instagram account as a feed post or story. Returns the media id and permalink.
// onContainer runs before media_publish (must succeed); onPublished runs right after Instagram returns
// the new media id.
export async function publishImage(
  igUserId: string,
  token: string,
  ownerId: string,
  bytes: Uint8Array,
  caption = '',
  type = 'post',
  onPublished?: (mediaId: string) => Promise<void>,
  onContainer?: (containerId: string) => Promise<void>,
) {
  const db = admin()
  const path = `${ownerId}/${crypto.randomUUID()}.jpg`
  let uploaded = false
  try {
    // 1) upload JPEG to the public temp bucket (Instagram fetches it by URL)
    const up = await db.storage.from('ig-temp').upload(path, bytes, { contentType: 'image/jpeg' })
    if (up.error) throw new PublishError('Fotoja nuk u ngarkua për Instagramin', 500)
    uploaded = true
    const imageUrl = db.storage.from('ig-temp').getPublicUrl(path).data.publicUrl
    // 2) create media container (safe to retry: an unpublished container just expires)
    const p = new URLSearchParams({ image_url: imageUrl, access_token: token })
    if (type === 'story') p.set('media_type', 'STORIES')
    else p.set('caption', caption)
    const r1 = await retrying(() =>
      fetchT(`${GRAPH}/${igUserId}/media`, { method: 'POST', body: p }),
    )
    const c = await readJson(r1)
    if (r1.status === 429)
      throw new PublishError('Instagrami kufizoi kërkesat. Provo pas pak.', 429)
    if (!r1.ok || !c.id) throw new PublishError(c.error?.message || 'Container failed', 400, c)
    // 3) wait until the container is ready (max ~40 s). Do not publish a container that never finished.
    let ready = false
    for (let i = 0; i < 20; i++) {
      const st = await readJson(
        await retrying(() =>
          fetchT(`${GRAPH}/${c.id}?fields=status_code&access_token=${encodeURIComponent(token)}`),
        ),
      )
      if (st.status_code === 'FINISHED') {
        ready = true
        break
      }
      if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED')
        throw new PublishError('Instagram could not process the image', 400, st)
      await sleep(2000)
    }
    if (!ready) throw new PublishError('Instagram could not process the image', 400)
    if (onContainer) await onContainer(String(c.id))
    // 4) publish. Exactly one attempt; anything but a clear 4xx rejection is an unknown outcome.
    let r2: Response
    try {
      r2 = await fetchT(`${GRAPH}/${igUserId}/media_publish`, {
        method: 'POST',
        body: new URLSearchParams({ creation_id: c.id, access_token: token }),
      })
    } catch (e) {
      console.error('media_publish outcome unknown', (e as Error)?.name)
      throw new UncertainPublishError()
    }
    const pub = await r2.json().catch(() => null)
    if (r2.status >= 500 || pub === null) throw new UncertainPublishError()
    if (!r2.ok || !pub.id) throw new PublishError(pub.error?.message || 'Publish failed', 400, pub)
    if (onPublished) await onPublished(String(pub.id))
    // 5) public link of the new post; retry once, it can lag. Failures here never undo the publish.
    let permalink: string | null = null
    for (let i = 0; i < 2 && !permalink; i++) {
      if (i) await sleep(1500)
      const link = await fetchT(
        `${GRAPH}/${pub.id}?fields=permalink&access_token=${encodeURIComponent(token)}`,
      )
        .then(readJson)
        .catch(() => ({}))
      permalink = link.permalink || null
    }
    return { id: String(pub.id), permalink }
  } finally {
    // A cleanup failure must never turn a successful publish into a failure.
    if (uploaded) {
      try {
        const { error } = await db.storage.from('ig-temp').remove([path])
        if (error) console.error('ig-temp cleanup failed', error.message)
      } catch (e) {
        console.error('ig-temp cleanup failed', (e as Error)?.message)
      }
    }
  }
}

type ReconcileRow = PostRow & {
  status: string
  ig_media_id: string | null
  ig_container_id: string | null
  publish_started_at: string | null
}
export const NOT_PUBLISHED_MSG =
  'Instagrami nuk e publikoi postimin. Mund ta planifikosh sërish ose ta kthesh në draft.'
const INTERRUPTED_MSG = 'Postimi u ndërpre. Kontrollo Instagramin para se ta planifikosh sërish.'

// Decides the real outcome of a row left in 'publishing' (interrupted) or 'unknown'.
// Never publishes. Returns the new status, or 'unknown' when Instagram could not be asked.
export async function reconcileRow(db: Db, row: ReconcileRow) {
  const mark = (status: string, extra: Record<string, unknown> = {}) =>
    db
      .from('posts')
      .update({ status, updated_at: nowIso(), ...extra })
      .eq('id', row.id)
      .eq('status', row.status)
  if (row.ig_media_id) {
    await mark('posted', { schedule_error: null })
    return 'posted'
  }
  if (!row.ig_container_id) {
    // media_publish was never called for this row
    await mark('failed', { schedule_error: INTERRUPTED_MSG })
    return 'failed'
  }
  let token: string, igUserId: string
  try {
    const { acc, token: t } = await accountToken(db, row.user_id)
    token = t
    igUserId = acc.ig_user_id
  } catch {
    await mark('unknown', { schedule_error: UNCERTAIN_MSG })
    return 'unknown'
  }
  const st = await retrying(() =>
    fetchT(
      `${GRAPH}/${row.ig_container_id}?fields=status_code&access_token=${encodeURIComponent(token)}`,
    ),
  )
    .then((r) => (r.ok ? readJson(r) : null))
    .catch(() => null)
  const code = st?.status_code
  if (code === 'PUBLISHED') {
    const media = await findPublishedMedia(igUserId, token, row)
    await mark('posted', {
      schedule_error: null,
      ...(media ? { ig_media_id: media.id, ig_permalink: media.permalink ?? null } : {}),
    })
    if (media)
      await prunePosted(db, row.user_id, row.id).catch((e) => console.error('prunePosted', e))
    return 'posted'
  }
  if (code === 'FINISHED' || code === 'ERROR' || code === 'EXPIRED') {
    await mark('failed', { schedule_error: NOT_PUBLISHED_MSG })
    return 'failed'
  }
  // IN_PROGRESS, unknown answer or no answer: keep it out of every retry path
  await mark('unknown', { schedule_error: UNCERTAIN_MSG })
  return 'unknown'
}

// Finds the media created by this row among the account's newest media (same caption, created after
// publish_started_at). Returns null unless exactly one item matches.
async function findPublishedMedia(igUserId: string, token: string, row: ReconcileRow) {
  const r = await retrying(() =>
    fetchT(
      `${GRAPH}/${igUserId}/media?fields=id,caption,timestamp,permalink&limit=10&access_token=${encodeURIComponent(token)}`,
    ),
  ).catch(() => null)
  if (!r?.ok) return null
  const list = ((await readJson(r)).data || []) as {
    id: string
    caption?: string
    timestamp?: string
    permalink?: string
  }[]
  const since = row.publish_started_at ? new Date(row.publish_started_at).getTime() - 60e3 : 0
  const want = (row.caption || '').trim()
  const hits = list.filter(
    (m) =>
      (m.caption || '').trim() === want &&
      (!m.timestamp || new Date(m.timestamp).getTime() >= since),
  )
  return hits.length === 1 ? hits[0] : null
}
