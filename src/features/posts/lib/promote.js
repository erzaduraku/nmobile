// "Ia vlen me u promovu": picks the ONE published post most worth boosting, from its organic Instagram stats.
// Score = engagement rate = interactions / reach (interactions = total_interactions, or likes+comments+saved+shares).
// Only posts that had time to collect data (age >= MIN_AGE_H, Instagram data can lag up to 48h)
// and enough reach (>= MIN_REACH) are compared, and only recent ones (<= MAX_AGE_D) are suggested.
// With 2+ comparable posts the best must beat the account average by >= 20%;
// with a single one it needs a good absolute rate (>= GOOD_RATE). Pure function, no React.
import { latestPosted } from './limits.js'

export const MIN_AGE_H = 24,
  MAX_AGE_D = 30,
  MIN_REACH = 50,
  LIFT = 1.2,
  GOOD_RATE = 0.05

export const interactions = (s) => (s ? (typeof s.total_interactions === 'number' ? s.total_interactions : (s.likes || 0) + (s.comments || 0) + (s.saved || 0) + (s.shares || 0)) : 0)
export const engagement = (s) => (s && s.reach > 0 ? interactions(s) / s.reach : null)
const pct = (r) => (r * 100).toFixed(r < 0.1 ? 1 : 0).replace('.', ',') + '%'

// Only the MAX_POSTED most recent published posts are analysed.
export function pickPromote(posts, now = Date.now()) {
  const rows = latestPosted(posts)
    .map((p) => {
      const s = p.ig_stats,
        at = Date.parse(s?.timestamp || p.created_at || p.updated_at)
      return { p, s, ageH: (now - at) / 36e5, rate: engagement(s) }
    })
    .filter((r) => r.s && r.rate != null && r.s.reach >= MIN_REACH && r.ageH >= MIN_AGE_H)
  if (!rows.length) return null
  // account average, weighted by reach (all mature posts, also older than MAX_AGE_D)
  const avg = rows.reduce((a, r) => a + interactions(r.s), 0) / rows.reduce((a, r) => a + r.s.reach, 0)
  const cand = rows.filter((r) => r.ageH <= MAX_AGE_D * 24).sort((a, b) => b.rate - a.rate)[0]
  if (!cand) return null
  const s = cand.s,
    saveShare = (s.saved || 0) + (s.shares || 0)
  const extra = saveShare >= 3 && saveShare / Math.max(1, interactions(s)) >= 0.3 ? ' Shumë e ruajnë dhe e ndajnë.' : ''
  if (rows.length >= 2) {
    if (cand.rate < avg * LIFT) return null
    const x = (cand.rate / avg).toFixed(1).replace('.', ',')
    return { id: cand.p.id, rate: cand.rate, avg, reason: `Angazhim ${pct(cand.rate)}, ${x}× mbi mesataren tënde (${pct(avg)}).${extra}` }
  }
  if (cand.rate < GOOD_RATE) return null
  return { id: cand.p.id, rate: cand.rate, avg, reason: `Angazhim ${pct(cand.rate)} nga ${s.reach} persona të arritur, shumë mirë.${extra}` }
}

/* ───────────── AI Ads Advisor: "Gjej postimin më të mirë për t'u promovuar" ─────────────
   Extends the logic above (same engagement/interactions helpers, same age/reach thresholds); no second algorithm.
   Step 1 (adCandidates): compares the published posts using ONLY Instagram statistics and shortlists up to
     AD_MAX_CANDIDATES. Posts are compared fairly: only posts old enough for their data to settle, same format
     (feed vs reel) when possible, and rates are shrunk towards the average so that a post with very little
     reach can't look like a winner by luck. Stories are skipped.
   Step 2 (the analyze-ad edge function): the vision model scores the image and caption of the shortlist.
   Step 3 (finalizeAdvice): the weighted score below picks the winner. The model never produces numbers
     about performance; it only describes the picture and the caption.
   If step 2 fails, step 3 still works from statistics alone. Pure functions, no React. */
export const AD_MAX_CANDIDATES = 3
export const CONFIDENT_REACH = 200 // below this the result is "not enough data yet"
export const SCORE_RECOMMEND = 65 // from this score (with a clear lead over the average) "Recommended"
// Initial weights (adjust after real-world use). Components missing for a post are left out and the rest re-scaled.
export const WEIGHTS = { engagement: 0.3, saves: 0.15, reach: 0.15, visual: 0.2, offer: 0.1, caption: 0.1 }
const PRIOR_REACH = 100 // strength of the pull towards the average, in "people reached"
const SAVE_REF = 0.015 // typical (saves+shares)/reach, used when there is nothing to compare with

const clamp100 = (x) => Math.max(0, Math.min(100, x))
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const median = (a) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}
const fmtOf = (s) => (s.media_product_type === 'REELS' ? 'REELS' : s.media_product_type === 'STORY' ? 'STORY' : 'FEED')
// ratio to a reference -> 0..100 (same as reference = 50, twice the reference = 100)
const rel = (v, ref) => (ref > 0 ? clamp100((v / ref) * 50) : null)
// weighted average of the components that exist
function weighted(parts) {
  let w = 0,
    t = 0
  for (const [k, v] of Object.entries(parts))
    if (typeof v === 'number') {
      w += WEIGHTS[k]
      t += WEIGHTS[k] * v
    }
  return w ? t / w : null
}

export function adCandidates(posts, now = Date.now()) {
  const rows = latestPosted(posts)
    .map((p) => {
      const s = p.ig_stats,
        at = Date.parse(s?.timestamp || p.created_at || p.updated_at)
      const reach = s?.reach > 0 ? s.reach : 0
      return { p, s, reach, ageH: (now - at) / 36e5, fmt: s ? fmtOf(s) : 'FEED', inter: interactions(s), saves: (s?.saved || 0) + (s?.shares || 0) }
    })
    .filter((r) => r.s && r.reach > 0 && r.fmt !== 'STORY' && r.ageH >= MIN_AGE_H)
  const usable = rows.filter((r) => r.reach >= MIN_REACH)
  if (!usable.length) return { candidates: [], compared: 0 }
  const peersOf = (r) => {
    const same = usable.filter((x) => x.fmt === r.fmt)
    return same.length >= 2 ? same : usable
  }
  const out = usable
    .filter((r) => r.ageH <= MAX_AGE_D * 24)
    .map((r) => {
      const peers = peersOf(r),
        many = peers.length >= 2
      const reachSum = peers.reduce((a, x) => a + x.reach, 0)
      const avgRate = peers.reduce((a, x) => a + x.inter, 0) / reachSum
      const avgSave = peers.reduce((a, x) => a + x.saves, 0) / reachSum
      const refRate = many ? avgRate : GOOD_RATE,
        refSave = many && avgSave > 0 ? avgSave : SAVE_REF
      // shrink towards the reference so low reach counts for less
      const shrink = (num, ref) => (num + PRIOR_REACH * ref) / (r.reach + PRIOR_REACH)
      const rate = r.inter / r.reach
      const parts = {
        engagement: rel(shrink(r.inter, refRate), refRate),
        saves: rel(shrink(r.saves, refSave), refSave),
        reach: many ? rel(r.reach, median(peers.map((x) => x.reach))) : null,
      }
      return {
        id: r.p.id,
        perf: weighted(parts),
        parts,
        reach: r.reach,
        rate,
        ageH: r.ageH,
        peers: peers.length,
        many,
        avgRate,
        confident: r.reach >= CONFIDENT_REACH,
        lift: many && avgRate > 0 ? rate / avgRate : null,
        saveShare: r.inter > 0 ? r.saves / r.inter : 0,
        // facts sent to the edge function (real data only; anything unknown stays null)
        facts: {
          id: r.p.id,
          media_id: r.p.ig_media_id || null,
          app_row: !r.p.igOnly,
          name: r.p.igOnly ? null : r.p.model || null,
          price: r.p.price || null,
          offer: r.p.offer || null,
          caption: String(r.p.caption || '').slice(0, 700) || null,
          format: r.fmt === 'REELS' ? 'reel' : 'post',
          days_old: Math.floor(r.ageH / 24),
          stats: {
            reach: r.reach,
            views: r.s.views ?? null,
            likes: r.s.likes ?? null,
            comments: r.s.comments ?? null,
            saves: r.s.saved ?? null,
            shares: r.s.shares ?? null,
            interactions: r.inter,
            engagement_rate_pct: +(rate * 100).toFixed(2),
          },
          vs_peers: many ? { compared_posts: peers.length, avg_engagement_rate_pct: +(avgRate * 100).toFixed(2), engagement_vs_avg: +(rate / avgRate).toFixed(2) } : null,
        },
      }
    })
    .sort((a, b) => b.confident - a.confident || b.perf - a.perf)
    .slice(0, AD_MAX_CANDIDATES) // well-measured posts first
  return { candidates: out, compared: usable.length }
}

// ai = { [post id]: validated answer of analyze-ad } (may be empty or partial).
// Returns { status: 'recommended' | 'test' | 'not_enough', id, score (0-100 or null), reasons[], improvements[], aiUsed }
export function finalizeAdvice(cands, ai = {}, compared = cands.length) {
  if (!cands.length) return { status: 'not_enough', id: null, score: null, reasons: [], improvements: [], aiUsed: false, compared }
  // the picture/caption count only when EVERY shortlisted post was analysed, so the comparison stays fair
  const aiUsed = cands.every((c) => ai[c.id]?.visual)
  const scored = cands
    .map((c) => {
      const a = aiUsed ? ai[c.id] : null
      const parts = {
        ...c.parts,
        visual: a ? mean([a.visual.product_visibility, a.visual.image_quality, a.visual.layout, a.visual.distractions]) * 10 : null,
        offer: a ? (mean([a.visual.price_visibility, a.caption.offer_clarity].filter((x) => typeof x === 'number')) ?? NaN) * 10 : null,
        caption: a ? mean([a.caption.call_to_action, a.caption.product_info]) * 10 : null,
      }
      if (Number.isNaN(parts.offer)) parts.offer = null
      return { c, score: Math.round(weighted(parts)) }
    })
    .sort((x, y) => y.c.confident - x.c.confident || y.score - x.score || y.c.reach - x.c.reach) // a thinly-measured post never beats a proven one
  const { c, score } = scored[0]
  const mine = ai[c.id] || null
  const strong = c.many ? c.rate >= c.avgRate * LIFT : c.rate >= GOOD_RATE
  const status = !c.confident ? 'not_enough' : score >= SCORE_RECOMMEND && strong ? 'recommended' : 'test'
  const reasons = [...(mine?.reasons?.length ? mine.reasons : statReasons(c))]
  const improvements = [...(mine?.improvements || [])]
  if (status === 'not_enough') reasons.unshift(`Postimi është parë nga vetëm ${c.reach} persona, ende shumë pak për ta quajtur fitues.`)
  return { status, id: c.id, score: status === 'not_enough' ? null : score, reasons: reasons.slice(0, 4), improvements: improvements.slice(0, 3), aiUsed, compared }
}
// Plain statistics reasons, used when the picture analysis is unavailable.
function statReasons(c) {
  const out = []
  if (c.lift) out.push(`Angazhimi është ${pct(c.rate)}, ${c.lift.toFixed(1).replace('.', ',')}× krahasuar me mesataren e postimeve të tua (${pct(c.avgRate)}).`)
  else out.push(`Angazhimi është ${pct(c.rate)} nga ${c.reach} persona të arritur.`)
  if (c.saveShare >= 0.3) out.push('Shumë njerëz e ruajnë dhe e ndajnë këtë postim.')
  if (c.parts.reach != null && c.parts.reach > 60) out.push('Ka arritur më shumë persona se postimet e tjera.')
  return out
}
