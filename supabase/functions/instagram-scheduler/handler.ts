// Publishes scheduled posts whose time has come. Called every 5 minutes by pg_cron (migration 015).
// Protected by the x-scheduler-secret header, checked against the Vault secret in the database.
import { admin, json } from '../_shared/common.ts'
import { publishPostRow } from '../_shared/publish.ts'

const BATCH = 3 // each publish can take ~45 s; stay well inside the function time limit
const STUCK_MIN = 15 // a row left in 'publishing' this long was interrupted (scheduled or manual publish)
const nowIso = () => new Date().toISOString()

type Db = ReturnType<typeof admin>

async function publishOne(db: Db, id: string) {
  // lock: only one run can move the row from 'scheduled' to 'publishing'
  const { data: row } = await db
    .from('posts')
    .update({ status: 'publishing', updated_at: nowIso() })
    .eq('id', id)
    .eq('status', 'scheduled')
    .select('*')
    .maybeSingle()
  if (!row) return { id, skipped: true }
  try {
    if (row.ig_media_id) {
      await db
        .from('posts')
        .update({ status: 'posted', schedule_error: null, updated_at: nowIso() })
        .eq('id', id)
      return { id, posted: row.ig_media_id, skipped: true }
    }
    const r = await publishPostRow(db, row)
    return { id, posted: r.id }
  } catch (e) {
    const { data: cur } = await db.from('posts').select('ig_media_id').eq('id', id).maybeSingle()
    if (cur?.ig_media_id) {
      await db
        .from('posts')
        .update({ status: 'posted', schedule_error: null, updated_at: nowIso() })
        .eq('id', id)
      return { id, posted: cur.ig_media_id }
    }
    const error = String((e as Error)?.message || e).slice(0, 300)
    await db
      .from('posts')
      .update({ status: 'failed', schedule_error: error, updated_at: nowIso() })
      .eq('id', id)
    return { id, error }
  }
}

export const handler = async (req: Request): Promise<Response> => {
  const db = admin()
  try {
    const { data: ok } = await db.rpc('check_scheduler_secret', {
      s: req.headers.get('x-scheduler-secret') || '',
    })
    if (ok !== true) return json({ error: 'Forbidden' }, 403)
    // A publish that already received a media id must not be marked failed and published again.
    await db
      .from('posts')
      .update({ status: 'posted', schedule_error: null, updated_at: nowIso() })
      .eq('status', 'publishing')
      .not('ig_media_id', 'is', null)
    await db
      .from('posts')
      .update({
        status: 'failed',
        schedule_error: 'Postimi u ndërpre. Kontrollo Instagramin para se ta planifikosh sërish.',
        updated_at: nowIso(),
      })
      .eq('status', 'publishing')
      .is('ig_media_id', null)
      .lt('updated_at', new Date(Date.now() - STUCK_MIN * 60e3).toISOString())
    const { data: due, error } = await db
      .from('posts')
      .select('id')
      .eq('status', 'scheduled')
      .lte('scheduled_at', nowIso())
      .order('scheduled_at')
      .limit(BATCH)
    if (error) return json({ error: error.message }, 500)
    const results = []
    for (const { id } of due || []) results.push(await publishOne(db, id))
    return json({ processed: results.length, results })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
}
