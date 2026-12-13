// Shared Instagram publishing flow, used by instagram-publish (manual) and instagram-scheduler (planned posts).
import { admin, freshToken, GRAPH } from './common.ts'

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

const nowIso = () => new Date().toISOString()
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
    await new Promise((r) => setTimeout(r, 500 * (i + 1)))
  }
  throw new PublishError(`Instagrami e pranoi postimin (${mediaId}), por ruajtja dështoi.`, 500)
}

// Publishes a post row that the caller has already locked (status 'publishing').
// The image is read from the private 'posts' bucket, never from the request.
// ig_media_id and status 'posted' are saved as soon as Instagram returns the media id, before the
// permalink lookup and the cleanup, so a later failure can never lead to a second publish.
export async function publishPostRow(db: Db, row: PostRow) {
  if (!row.image_path) throw new PublishError('Mungon fotoja e postimit', 400)
  if (!ownsPath(row.user_id, row.image_path))
    throw new PublishError('Fotoja nuk i përket këtij postimi', 400)
  const { data: acc } = await db
    .from('instagram_accounts')
    .select('*')
    .eq('user_id', row.user_id)
    .maybeSingle()
  if (!acc) throw new PublishError('Instagrami nuk është i lidhur', 400)
  const token = await freshToken(acc)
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
  )
  if (r.permalink) await db.from('posts').update({ ig_permalink: r.permalink }).eq('id', row.id)
  await prunePosted(db, row.user_id, row.id).catch((e) => console.error('prunePosted', e))
  return r
}

// Publishes JPEG bytes to an Instagram account as a feed post or story. Returns the media id and permalink.
// onPublished runs right after Instagram returns the new media id.
export async function publishImage(
  igUserId: string,
  token: string,
  ownerId: string,
  bytes: Uint8Array,
  caption = '',
  type = 'post',
  onPublished?: (mediaId: string) => Promise<void>,
) {
  const db = admin()
  const path = `${ownerId}/${crypto.randomUUID()}.jpg`
  let uploaded = false
  try {
    // 1) upload JPEG to the public temp bucket (Instagram fetches it by URL)
    const up = await db.storage.from('ig-temp').upload(path, bytes, { contentType: 'image/jpeg' })
    if (up.error) throw new PublishError(up.error.message, 500)
    uploaded = true
    const imageUrl = db.storage.from('ig-temp').getPublicUrl(path).data.publicUrl
    // 2) create media container
    const p = new URLSearchParams({ image_url: imageUrl, access_token: token })
    if (type === 'story') p.set('media_type', 'STORIES')
    else p.set('caption', caption)
    const r1 = await fetch(`${GRAPH}/${igUserId}/media`, { method: 'POST', body: p })
    const c = await r1.json()
    if (!r1.ok || !c.id) throw new PublishError(c.error?.message || 'Container failed', 400, c)
    // 3) wait until the container is ready (max ~40 s). Do not publish a container that never finished.
    let ready = false
    for (let i = 0; i < 20; i++) {
      const st = await (
        await fetch(`${GRAPH}/${c.id}?fields=status_code&access_token=${token}`)
      ).json()
      if (st.status_code === 'FINISHED') {
        ready = true
        break
      }
      if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED')
        throw new PublishError('Instagram could not process the image', 400, st)
      await new Promise((r) => setTimeout(r, 2000))
    }
    if (!ready) throw new PublishError('Instagram could not process the image', 400)
    // 4) publish
    const r2 = await fetch(`${GRAPH}/${igUserId}/media_publish`, {
      method: 'POST',
      body: new URLSearchParams({ creation_id: c.id, access_token: token }),
    })
    const pub = await r2.json()
    if (!r2.ok || !pub.id) throw new PublishError(pub.error?.message || 'Publish failed', 400, pub)
    if (onPublished) await onPublished(String(pub.id))
    // 5) public link of the new post; retry once, it can lag
    let permalink: string | null = null
    for (let i = 0; i < 2 && !permalink; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1500))
      const link = await (
        await fetch(`${GRAPH}/${pub.id}?fields=permalink&access_token=${token}`)
      )
        .json()
        .catch(() => ({}))
      permalink = link.permalink || null
    }
    return { id: String(pub.id), permalink }
  } finally {
    if (uploaded) await db.storage.from('ig-temp').remove([path])
  }
}
