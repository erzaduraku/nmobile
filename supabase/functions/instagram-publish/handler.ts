// Publishes one of the CURRENT user's saved posts to their Instagram account (feed post or story).
// Body: { post_id }  ->  { id, permalink, already? }
// The app saves the row and its final JPEG (image_path) first. This function owns the rest:
// - lock: the row moves from 'draft' / 'exported' to 'publishing' in one conditional update,
//   so two calls (double click, retry, second tab) cannot both publish it;
// - a row that already has ig_media_id is never published again (the stored result is returned);
// - status 'posted', ig_media_id and ig_permalink are saved here, not by the browser;
// - on a failure where Instagram certainly did not publish, the row goes back to its previous status
//   so the user can retry;
// - when the media_publish outcome is unknown (timeout, network, 5xx, media id not saved) the row
//   becomes 'unknown' and is never retried automatically; instagram-scheduler reconciles it with
//   Instagram (migration 022). A row left in 'publishing' by a crash is reconciled the same way.
import { admin, cors, json, userFrom } from '../_shared/common.ts'
import {
  publishPostRow,
  PublishError,
  UNCERTAIN_MSG,
  UncertainPublishError,
} from '../_shared/publish.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STARTABLE = ['draft', 'exported'] // planned rows belong to the scheduler

export const handler = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const db = admin()
  let locked: { id: string; prev: string } | null = null
  try {
    const user = await userFrom(req)
    if (!user) return json({ error: 'Not logged in' }, 401)
    const body = await req.json().catch(() => ({}))
    const postId = String(body?.post_id || '')
    if (!UUID.test(postId)) return json({ error: 'Mungon postimi.' }, 400)

    const { data: cur } = await db
      .from('posts')
      .select('id, status, ig_media_id, ig_permalink')
      .eq('id', postId)
      .eq('user_id', user.id)
      .maybeSingle()
    if (!cur) return json({ error: 'Postimi nuk u gjet.' }, 404)
    if (cur.ig_media_id)
      return json({ id: cur.ig_media_id, permalink: cur.ig_permalink, already: true })
    if (!STARTABLE.includes(cur.status)) {
      const msg =
        cur.status === 'publishing'
          ? 'Ky postim po publikohet tashmë.'
          : cur.status === 'unknown'
            ? UNCERTAIN_MSG
            : 'Ky postim është i planifikuar. Anuloje planifikimin para se ta postosh tani.'
      return json({ error: msg, code: 'busy' }, 409)
    }

    const { data: row } = await db
      .from('posts')
      .update({ status: 'publishing', schedule_error: null, updated_at: new Date().toISOString() })
      .eq('id', postId)
      .eq('user_id', user.id)
      .eq('status', cur.status)
      .is('ig_media_id', null)
      .select('id, user_id, image_path, caption, type')
      .maybeSingle()
    if (!row) return json({ error: 'Ky postim po publikohet tashmë.', code: 'busy' }, 409)
    locked = { id: row.id, prev: cur.status }

    const r = await publishPostRow(db, row)
    return json({ id: r.id, permalink: r.permalink })
  } catch (e) {
    if (locked) {
      // Instagram may have accepted the post before a later step failed: then it is published.
      const { data: now } = await db
        .from('posts')
        .select('ig_media_id, ig_permalink')
        .eq('id', locked.id)
        .maybeSingle()
      if (now?.ig_media_id) return json({ id: now.ig_media_id, permalink: now.ig_permalink })
      if (e instanceof UncertainPublishError) {
        await db
          .from('posts')
          .update({
            status: 'unknown',
            schedule_error: e.message,
            updated_at: new Date().toISOString(),
          })
          .eq('id', locked.id)
          .eq('status', 'publishing')
        return json({ error: e.message, code: 'unknown' }, 502)
      }
      await db
        .from('posts')
        .update({
          status: locked.prev,
          ig_container_id: null,
          publish_started_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', locked.id)
        .eq('status', 'publishing')
        .is('ig_media_id', null)
    }
    if (e instanceof PublishError)
      return json(
        e.details === undefined ? { error: e.message } : { error: e.message, details: e.details },
        e.status,
      )
    console.error('instagram-publish', e)
    return json({ error: 'Postimi dështoi. Provo sërish.' }, 500)
  }
}
