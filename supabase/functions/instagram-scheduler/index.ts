// Publishes scheduled posts whose time has come. Called every 5 minutes by pg_cron (migration 015).
// Protected by the x-scheduler-secret header, checked against the Vault secret in the database.
import { admin, freshToken, json } from '../_shared/common.ts'
import { publishImage, UnknownResultError } from '../_shared/publish.ts'

const BATCH = 3 // each publish can take ~45 s; stay well inside the function time limit
const MAX_POSTED = 20 // same limit as src/features/posts/limits.js
const STUCK_MIN = 15 // a row left in 'publishing' this long was interrupted
const FILE_COLS = ['image_path', 'photo_path', 'photo2_path', 'photo_orig_path']
const nowIso = () => new Date().toISOString()

type Db = ReturnType<typeof admin>

// Keeps room for one more posted row: removes the oldest posted rows (files first, then rows).
async function prunePosted(db: Db, uid: string, keepId: string) {
  const { data } = await db.from('posts').select(['id', ...FILE_COLS].join(',')).eq('user_id', uid).eq('status', 'posted').neq('id', keepId).order('updated_at', { ascending: false })
  const old = (data || []).slice(MAX_POSTED - 1) as unknown as Record<string, string | null>[]
  if (!old.length) return
  const files = old.flatMap((r) => FILE_COLS.map((c) => r[c]).filter(Boolean)) as string[]
  if (files.length) await db.storage.from('posts').remove(files)
  await db.from('posts').delete().in('id', old.map((r) => r.id))
}

async function publishOne(db: Db, id: string) {
  // lock: only one run can move the row from 'scheduled' to 'publishing'
  const { data: row } = await db.from('posts').update({ status: 'publishing', updated_at: nowIso() }).eq('id', id).eq('status', 'scheduled').select('*').maybeSingle()
  if (!row) return { id, skipped: true }
  let r: Awaited<ReturnType<typeof publishImage>>
  try {
    if (!row.image_path) throw new Error('Mungon fotoja e postimit')
    const { data: acc } = await db.from('instagram_accounts').select('*').eq('user_id', row.user_id).maybeSingle()
    if (!acc) throw new Error('Instagrami nuk është i lidhur')
    const token = await freshToken(acc)
    const file = await db.storage.from('posts').download(row.image_path)
    if (file.error || !file.data) throw new Error('Fotoja nuk u gjet në server')
    r = await publishImage(acc.ig_user_id, token, row.user_id, new Uint8Array(await file.data.arrayBuffer()), row.caption || '', row.type || 'post')
  } catch (e) {
    // The post may be live: the row stays 'publishing' and is never retried; the STUCK_MIN check below warns the user.
    if (e instanceof UnknownResultError) { console.error('instagram-scheduler: publish result unknown', id); return { id, unknown: true } }
    const error = String((e as Error)?.message || e).slice(0, 300)
    await db.from('posts').update({ status: 'failed', schedule_error: error, updated_at: nowIso() }).eq('id', id)
    return { id, error }
  }
  // The post is live on Instagram from here on: nothing below may mark it 'failed' (the user would post it twice).
  // Room is freed before the row becomes 'posted', otherwise the trigger of migration 014 deletes the oldest rows
  // and leaves their photos behind. If that fails, the row still becomes 'posted'.
  try { await prunePosted(db, row.user_id, row.id) } catch (e) { console.error('instagram-scheduler: prunePosted failed', id, String(e)) }
  // Not saved (supabase-js returns the error, it rarely throws): the row stays 'publishing', and after STUCK_MIN
  // the check below asks the user to look at Instagram before planning it again.
  try {
    const { error } = await db.from('posts').update({ status: 'posted', ig_media_id: r.id, ig_permalink: r.permalink, schedule_error: null, updated_at: nowIso() }).eq('id', id)
    if (error) throw new Error(error.message)
  } catch (e) {
    console.error('instagram-scheduler: published but not saved as posted', id, r.id, String(e))
    return { id, posted: r.id, saved: false }
  }
  return { id, posted: r.id }
}

Deno.serve(async (req) => {
  const db = admin()
  try {
    const { data: ok } = await db.rpc('check_scheduler_secret', { s: req.headers.get('x-scheduler-secret') || '' })
    if (ok !== true) return json({ error: 'Forbidden' }, 403)
    await db.from('posts').update({ status: 'failed', schedule_error: 'Postimi u ndërpre. Kontrollo Instagramin para se ta planifikosh sërish.', updated_at: nowIso() })
      .eq('status', 'publishing').lt('updated_at', new Date(Date.now() - STUCK_MIN * 60e3).toISOString())
    const { data: due, error } = await db.from('posts').select('id').eq('status', 'scheduled').lte('scheduled_at', nowIso()).order('scheduled_at').limit(BATCH)
    if (error) return json({ error: error.message }, 500)
    const results = []
    for (const { id } of due || []) results.push(await publishOne(db, id))
    return json({ processed: results.length, results })
  } catch (e) { return json({ error: String(e) }, 500) }
})
