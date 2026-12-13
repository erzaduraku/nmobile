// Publishes scheduled posts whose time has come. Called every 5 minutes by pg_cron (migrations 015/021).
// Protected by the x-scheduler-secret header, checked against the Vault secret in the database.
//
// Each run:
// 1) rows in 'publishing' that already have a media id become 'posted';
// 2) rows left in 'publishing' for STUCK_MIN minutes, and 'unknown' rows, are reconciled with Instagram
//    (reconcileRow, never re-published): container PUBLISHED -> posted, not published -> failed,
//    no answer -> unknown (checked again next run);
// 3) up to BATCH due 'scheduled' rows are claimed one by one with a conditional update and published.
// Timestamps are timestamptz (UTC); the app converts the user's local time when it saves scheduled_at.
import { admin, json } from '../_shared/common.ts'
import { publishPostRow, reconcileRow, UncertainPublishError } from '../_shared/publish.ts'

const BATCH = 3 // each publish can take ~45 s; stay well inside the function time limit
const RECONCILE_BATCH = 10
const STUCK_MIN = 15 // a row left in 'publishing' this long was interrupted (scheduled or manual publish)
const nowIso = () => new Date().toISOString()
const log = (event: string, data: Record<string, unknown>) =>
  console.log(JSON.stringify({ fn: 'instagram-scheduler', event, ...data }))

type Db = ReturnType<typeof admin>
const RECONCILE_COLS =
  'id, user_id, image_path, caption, type, status, ig_media_id, ig_container_id, publish_started_at'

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
    // unknown outcome: never 'failed' (a failed row can be rescheduled and published twice)
    const status = e instanceof UncertainPublishError ? 'unknown' : 'failed'
    await db
      .from('posts')
      .update({ status, schedule_error: error, updated_at: nowIso() })
      .eq('id', id)
      .eq('status', 'publishing')
    return { id, status, error }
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
    // Interrupted or uncertain publishes: ask Instagram, never publish again.
    const { data: open } = await db
      .from('posts')
      .select(RECONCILE_COLS)
      .or(
        `status.eq.unknown,and(status.eq.publishing,updated_at.lt.${new Date(Date.now() - STUCK_MIN * 60e3).toISOString()})`,
      )
      .order('updated_at')
      .limit(RECONCILE_BATCH)
    const reconciled = []
    for (const row of open || []) {
      try {
        reconciled.push({ id: row.id, status: await reconcileRow(db, row) })
      } catch (e) {
        log('reconcile_error', { id: row.id, error: String((e as Error)?.message).slice(0, 200) })
      }
    }
    const { data: due, error } = await db
      .from('posts')
      .select('id')
      .eq('status', 'scheduled')
      .lte('scheduled_at', nowIso())
      .order('scheduled_at')
      .limit(BATCH)
    if (error) {
      log('due_query_error', { error: error.message })
      return json({ error: 'Scheduler failed' }, 500)
    }
    const results = []
    for (const { id } of due || []) results.push(await publishOne(db, id))
    log('run', { processed: results.length, reconciled: reconciled.length })
    return json({ processed: results.length, results, reconciled })
  } catch (e) {
    log('run_error', { error: String((e as Error)?.message || e).slice(0, 200) })
    return json({ error: 'Scheduler failed' }, 500)
  }
}
